/* eslint-disable @typescript-eslint/array-type -- hoopsight kod stili */
// OTOMATİK KOPYA: hoopsight/engine/src/engine.ts @ 0dcc603. Elle düzenlemeyin; tools/app/sync_engine.sh ile güncelleyin.
// Karar motoru. M0 iskeleti: uçtan uca akış çalışır; P3 (Kalman/parabol), P6 (atış türü) ve
// P7 (zamansal sınıflandırıcı) M2/M5'te bu iskeletin içine yerleşir.

import type { EngineConfig } from './config';
import { applyHomography } from './geometry';
import { decidePointsByLine } from './lines';
import { decidePosition } from './positions';
import { classifyShotType, shotTypeFeatures } from './shottype';
import { BallTrail, type TrailPoint } from './balltrack';
import { analyzeForm, DEFAULT_FORM, type PoseFrame } from './form';
import { DEFAULT_RELEASE, releaseMetrics } from './release';
import { decidePointsByDistance } from './threepoint';
import type { Ambiguity, Calibration, Detection, FrameInput, Pose, ShotEvent, ShotType, Vec2 } from './types';
import { classifyZone } from './zones';

type Box = { x1: number; y1: number; x2: number; y2: number };
type RimPhase = 'idle' | 'above';
export type EngineStatus = 'ok' | 'paused_camera_moved' | 'no_calibration';
export type EngineOptions = {
  mode?: 'normal' | 'free_throw';
  allowedZones?: string[];
  /** Kameranın odak uzaklığı (görüntü pikseli); bırakma açısında mesafe için. Yoksa 26 mm eşdeğeri varsayılır. */
  focalPx?: number;
};

function best(dets: Detection[], cls: string, minScore: number): Detection | undefined {
  let b: Detection | undefined;
  for (const d of dets) if (d.cls === cls && d.score >= minScore && (!b || d.score > b.score)) b = d;
  return b;
}

/** y = a t² + b t + c en küçük kareler (t saniye). */
export function fitParabola(pts: Array<[number, number, number]>): [number, number, number] | undefined {
  if (pts.length < 3) return undefined;
  const t0 = pts[0]![0];
  let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, y0 = 0, y1 = 0, y2 = 0;
  for (const [t, , y] of pts) {
    const u = (t - t0) / 1000;
    s0++; s1 += u; s2 += u * u; s3 += u ** 3; s4 += u ** 4; y0 += y; y1 += u * y; y2 += u * u * y;
  }
  // [s4 s3 s2; s3 s2 s1; s2 s1 s0] [a b c] = [y2 y1 y0]
  const det = (m: number[]) => m[0]! * (m[4]! * m[8]! - m[5]! * m[7]!) - m[1]! * (m[3]! * m[8]! - m[5]! * m[6]!) + m[2]! * (m[3]! * m[7]! - m[4]! * m[6]!);
  const M = [s4, s3, s2, s3, s2, s1, s2, s1, s0];
  const D = det(M);
  if (Math.abs(D) < 1e-12) return undefined;
  const col = (i: number) => { const m = M.slice(); m[i] = y2; m[i + 3] = y1; m[i + 6] = y0; return det(m) / D; };
  return [col(0), col(1), col(2)];
}

export class BasketEngine {
  private cfg: EngineConfig;
  private opts: EngineOptions;
  private calib?: Calibration;
  private rim?: Box;
  private track: Array<[number, number, number, number]> = []; // [t, x, y, genişlik] görüntü pikseli
  private cooldownUntil = -Infinity;
  private rimCandidate?: Box;
  private rimJump = 0;
  /** Şut sırasında çember kutusu alt kenarının en büyük sapması / çember genişliği (file hareketi). */
  private netMax = 0;
  /** Kamera değişimi sayısı (çember yeni konuma alındı). */
  rimMoves = 0;
  private phase: RimPhase = 'idle';
  private tAbove = 0;
  private lastBallT = -Infinity;
  private feetCourt: Vec2[] = [];
  private shotFeet: Vec2[] = [];
  private shotLine?: FrameInput['lineObservation'];
  /** Oyuncu kutuları geçmişi (şutörü ve ayak noktasını bulmak için), shot.windowMs kadar. */
  private players: Array<[number, Box[]]> = [];
  private feetPx: Vec2[] = [];
  /** Şut başladığında bulunan şutör ayak noktaları (görüntü pikseli). */
  private shotFeetPx: Vec2[] = [];
  private shotFeetT = 0;
  private stats = { shots: 0, ambiguous: 0 };
  /** Çizim için top izi (tahmine en yakın top, boşluklar dolu); basket kararı ayrı izden (track) verilir. */
  private trail = new BallTrail({ keepMs: 6000 }); // bırakma süresi için bırakıştan 2 sn öncesi de gerekir
  /** Poz geçmişi (varsa): şutörün ayakları ayak bileklerinden. */
  private poses: Array<[number, Pose[]]> = [];
  status: EngineStatus = 'no_calibration';

  constructor(cfg: EngineConfig, opts: EngineOptions = {}, calib?: Calibration) {
    this.cfg = cfg;
    this.opts = opts;
    if (calib) this.setCalibration(calib);
  }

  setCalibration(c: Calibration): void {
    this.calib = c;
    this.rim = { ...c.rim };
    this.status = 'ok';
  }

  /** Görselleştirme/hata ayıklama için iç durum (uygulama ve replay arayüzü kullanabilir). */
  debugState(): { phase: RimPhase; rim?: Box; track: Array<[number, number, number, number]>; cooldown: boolean; t?: number; trail: TrailPoint[] } {
    const last = this.track[this.track.length - 1];
    return {
      phase: this.phase, rim: this.rim, track: this.track, cooldown: (last?.[0] ?? -Infinity) < this.cooldownUntil, t: last?.[0],
      trail: this.trail.points((last?.[0] ?? 0) - 1500),
    };
  }

  /** Bir denemedeki belirsiz şut oranı uyarı eşiğini aştı mı (§5). */
  get ambiguousWarning(): boolean {
    return this.stats.shots >= 5 && this.stats.ambiguous / this.stats.shots > this.cfg.session.ambiguousWarnRate;
  }

  push(f: FrameInput): ShotEvent[] {
    if (f.driftPx !== undefined && f.driftPx > this.cfg.drift.maxPx) {
      this.status = 'paused_camera_moved'; // §5: oyun duraklatılır, yeniden kalibrasyon
      this.reset();
      return [];
    }
    if (!this.calib || this.status !== 'ok') return [];
    const { classes, minScore } = this.cfg.detector;

    if (f.feet?.length) {
      this.feetPx = f.feet;
      this.feetCourt = f.feet.map((p) => applyHomography(this.calib!.H, p));
    }
    const ps = f.detections.filter((d) => d.cls === classes.player && d.score >= minScore.player);
    this.players.push([f.t, ps.map(({ x1, y1, x2, y2 }) => ({ x1, y1, x2, y2 }))]);
    if (f.poses?.length) this.poses.push([f.t, f.poses]);
    // Form analizi bırakıştan 1,2 sn öncesine bakar; sonuç çembere varıştan (top kaybolursa +1,2 sn) sonra çıkar
    while (this.poses.length && this.poses[0]![0] < f.t - this.cfg.shot.windowMs - 2000) this.poses.shift();
    while (this.players.length && this.players[0]![0] < f.t - this.cfg.shot.windowMs) this.players.shift();
    this.trackRim(best(f.detections, classes.rim, minScore.rim));

    this.trail.push(f.t, f.detections);
    const ball = best(f.detections, classes.ball, minScore.ball);
    if (ball) {
      this.track.push([f.t, (ball.x1 + ball.x2) / 2, (ball.y1 + ball.y2) / 2, ball.x2 - ball.x1]);
      this.lastBallT = f.t;
    }
    const minT = f.t - this.cfg.shot.windowMs;
    while (this.track.length && this.track[0]![0] < minT) this.track.shift();

    return this.stepRim(f);
  }

  /**
   * Çember takibi: yakın tespitlerle yumuşak güncelleme (küçük kayma); art arda `jumpFrames` kare uzakta
   * görülürse kamera değişti sayılır, çember yeni konuma alınır ve yarım şut silinir.
   */
  private trackRim(d: Detection | undefined): void {
    if (!d || !this.rim) return;
    const { alpha, jumpFrames, maxShift } = this.cfg.rimTrack;
    const r = this.rim;
    const w = r.x2 - r.x1;
    const dist = Math.hypot((d.x1 + d.x2 - r.x1 - r.x2) / 2, (d.y1 + d.y2 - r.y1 - r.y2) / 2);
    const sizeOk = (d.x2 - d.x1) > 0.5 * w && (d.x2 - d.x1) < 2 * w;
    if (dist <= maxShift * w && sizeOk) {
      this.rimJump = 0;
      // File sallanınca dedektörün çember kutusunun alt kenarı oynar: şut sırasında bu sapma ölçülür.
      if (this.phase === 'above') this.netMax = Math.max(this.netMax, Math.abs(d.y2 - r.y2) / w);
      if (this.phase === 'idle') {
        r.x1 += alpha * (d.x1 - r.x1); r.y1 += alpha * (d.y1 - r.y1);
        r.x2 += alpha * (d.x2 - r.x2); r.y2 += alpha * (d.y2 - r.y2);
      }
      return;
    }
    const near = this.rimCandidate && Math.hypot((d.x1 + d.x2 - this.rimCandidate.x1 - this.rimCandidate.x2) / 2,
      (d.y1 + d.y2 - this.rimCandidate.y1 - this.rimCandidate.y2) / 2) <= maxShift * (d.x2 - d.x1);
    this.rimCandidate = { x1: d.x1, y1: d.y1, x2: d.x2, y2: d.y2 };
    this.rimJump = near ? this.rimJump + 1 : 1;
    if (this.rimJump >= jumpFrames) {
      this.rim = { ...this.rimCandidate };
      this.rimJump = 0;
      this.rimMoves++;
      this.reset();
    }
  }

  /** P7 durum makinesi (basit sürüm): çemberin üstü -> çember düzlemini içeriden geçiş -> altı. */
  private stepRim(f: FrameInput): ShotEvent[] {
    const rim = this.rim!;
    const w = rim.x2 - rim.x1;
    const cx = (rim.x1 + rim.x2) / 2;
    // Boyut kapısı: çember yakınındaki top çemberle uyumlu boyutta olmalı (gerçekte ≈ 0,53 × çember).
    // Kameraya yakın top görüntüde çemberin üstünde görünebilir; büyüklüğünden elenir (derinlik ipucu).
    const ok = (p: [number, number, number, number]) => p[3] <= this.cfg.made.maxBallRimRatio * w;
    const okTrack = this.track.filter(ok);
    const last = okTrack[okTrack.length - 1];

    if (this.phase === 'idle') {
      if (f.t < this.cooldownUntil) return [];
      if (last && last[0] === f.t && last[2] < rim.y1 && Math.abs(last[1] - cx) < 1.5 * w) {
        this.phase = 'above';
        this.tAbove = f.t;
        this.netMax = 0;
        this.shotFeet = this.feetCourt.slice();
        this.shotFeetT = f.t;
        this.shotFeetPx = this.feetPx.length ? this.feetPx.slice() : this.shooterFeetFromBoxes();
        this.shotLine = f.lineObservation;
      }
      return [];
    }

    // above
    const m = this.cfg.made;
    /**
     * Top fileye girince çoğu zaman görünmez olur. Son görüldüğü yer çemberin hemen üstünde, çember hizasında
     * ve aşağı iniyorsa VE bu sırada file hareket ettiyse basket sayılır (§2: file hareketi belirleyici ipucu).
     */
    const throughNet = (p?: [number, number, number, number], q?: [number, number, number, number]): boolean =>
      !!p && !!q && p[2] > q[2] && p[1] > rim.x1 - 0.1 * w && p[1] < rim.x2 + 0.1 * w &&
      p[2] > rim.y1 - 1.5 * w && p[2] < rim.y2 && this.netMax >= m.netMotionMin;
    const netConf = () => Math.min(0.95, 0.86 + this.netMax / 2);
    if (f.t - this.tAbove > m.rimTimeoutMs) return [this.resolve(f.t, false, 0.5, ['rim_depth'])];
    // Yüksek atışta top kısa süre kadraj/kırpıntı dışına çıkar; bu süre kadar beklenir.
    if (f.t - this.lastBallT > m.ballLostMs) {
      const [p, q] = [okTrack[okTrack.length - 1], okTrack[okTrack.length - 2]];
      return throughNet(p, q) ? [this.resolve(f.t, true, netConf(), [])] : [this.resolve(f.t, false, 0.5, ['ball_lost'])];
    }
    if (!last || last[0] !== f.t) return [];
    const yMid = (rim.y1 + rim.y2) / 2;
    const prev = okTrack[okTrack.length - 2];
    if (prev && prev[2] < yMid && last[2] >= yMid && Math.hypot(last[1] - prev[1], last[2] - prev[2]) > m.maxJumpRim * w) {
      // Top görünmezken çok uzağa sıçramış (fileye girip yerde yeniden görülmüş): düz çizgiyle geçiş hesaplanmaz.
      const before = okTrack[okTrack.length - 3];
      return throughNet(prev, before) ? [this.resolve(f.t, true, netConf(), [])] : [this.resolve(f.t, false, 0.5, ['ball_lost'])];
    }
    if (prev && prev[2] < yMid && last[2] >= yMid) {
      const k = (yMid - prev[2]) / (last[2] - prev[2]);
      const xCross = prev[1] + k * (last[1] - prev[1]);
      const inside = xCross > rim.x1 && xCross < rim.x2;
      if (!inside) return [this.resolve(f.t, false, 0.9, [])];
      // Kamera arkada: ön/arka çember derinliği ayırt edilemez (§2). Merkeze yakın geçiş daha güvenilir.
      const conf = Math.abs(xCross - cx) < 0.35 * w ? 0.9 : 0.6;
      return [this.resolve(f.t, true, conf, conf < this.cfg.made.minConfidence ? ['rim_depth'] : [])];
    }
    return [];
  }

  /** Bırakış: topun tMax'tan önce bir oyuncu kutusunun içinde son görüldüğü iz noktası ve o kutu. */
  private findRelease(tMax: number): { t: number; x: number; y: number; w: number; box: Box } | undefined {
    // Oyuncular yalnız tam karede bulunur (5 Hz); kırpıntı karelerinde liste boş. En yakın dolu kare (±300 ms).
    const at = (t: number) => {
      let bestI = -1;
      for (let i = 0; i < this.players.length; i++) {
        const [pt, bs] = this.players[i]!;
        if (bs.length && Math.abs(pt - t) <= 300 && (bestI < 0 || Math.abs(pt - t) < Math.abs(this.players[bestI]![0] - t))) bestI = i;
      }
      return bestI < 0 ? [] : this.players[bestI]![1];
    };
    for (let i = this.track.length - 1; i >= 0; i--) {
      const [t, x, y, w] = this.track[i]!;
      if (t > tMax) continue;
      for (const b of at(t)) {
        const m = 0.15 * (b.x2 - b.x1);
        if (x > b.x1 - m && x < b.x2 + m && y > b.y1 - m && y < b.y2) return { t, x, y, w, box: b };
      }
    }
    return undefined;
  }

  /** §4.3 atış türü (turnike/smaç), poz gelene kadar top izi + oyuncu kutusu kurallarıyla. */
  private shotType(t: number): { type: ShotType; info?: ShotEvent['shotTypeInfo'] } {
    if (this.opts.mode === 'free_throw') return { type: 'free_throw' };
    if (!this.rim) return { type: 'jump_shot' };
    const court = this.calib?.court;
    let feetM: number | undefined;
    if (court && this.shotFeetPx.length) {
      const fc = this.shotFeetPx.map((p) => applyHomography(court.H, p));
      feetM = Math.min(...fc.map((p) => Math.hypot(p.x, p.y)));
    }
    // Çember düzlemine varış: geçiş karesi; top kaybolduysa (fileye girdi ya da kadraj dışı) son görüldüğü an
    const tArr = Math.min(t, this.lastBallT);
    // Bırakış en geç topun çemberin üstüne ilk çıktığı an: sonrasında fileden düşen top (kamera arkadayken) atış
    // sonrası kolları yukarıdaki şutörün kutusuna düşer ve bırakış sanılır (warmup serbest atışları).
    const rel = this.findRelease(Math.min(tArr, this.tAbove));
    const f = shotTypeFeatures(this.track.map(([tt, x, y]) => [tt, x, y]), rel, this.rim, tArr, feetM);
    if (!f) return { type: 'jump_shot' };
    const d = classifyShotType(f, this.cfg.shotType);
    return { type: d.type, info: { ...f, near: d.near } };
  }

  /**
   * P5 (poz) gelene kadar yedek: topun son kez bir oyuncu kutusunun içinde görüldüğü an bırakış sayılır; o oyuncunun
   * bırakıştan önceki 0,8 sn içindeki en alçak kutusunun (yerdeyken) alt kenarından iki ayak noktası.
   */
  private shooterFeetFromBoxes(): Vec2[] {
    const rel = this.findRelease(Infinity);
    if (!rel) return [];
    let low = rel.box, lowT = rel.t;
    for (const [t, boxes] of this.players) {
      if (t < rel.t - 800 || t > rel.t) continue;
      const w = low.x2 - low.x1;
      for (const b of boxes) {
        const same = Math.abs((b.x1 + b.x2) / 2 - (rel.box.x1 + rel.box.x2) / 2) < 0.6 * w;
        if (same && b.y2 > low.y2) { low = b; lowT = t; }
      }
    }
    const w = low.x2 - low.x1;
    // Poz varsa: aynı oyuncunun bu aralıktaki pozlarından ayak bilekleri en aşağıda olanı (yerdeyken)
    const ank = this.anklesNear(rel.t, rel.box);
    if (ank) { this.shotFeetT = ank.t; return ank.feet; }
    this.shotFeetT = lowT;
    return [{ x: low.x1 + 0.3 * w, y: low.y2 }, { x: low.x2 - 0.3 * w, y: low.y2 }];
  }

  /** Bırakıştan önceki 0,8 sn'de, bırakıştaki oyuncu kutusuyla eşleşen pozlardan ayak bilekleri en aşağıda olanı. */
  private anklesNear(tRel: number, box: Box): { t: number; feet: Vec2[] } | undefined {
    const cx = (box.x1 + box.x2) / 2, w = box.x2 - box.x1;
    let best: { t: number; feet: Vec2[]; y: number } | undefined;
    for (const [t, ps] of this.poses) {
      if (t < tRel - 800 || t > tRel) continue;
      for (const p of ps) {
        if (Math.abs((p.box.x1 + p.box.x2) / 2 - cx) > 0.6 * w) continue;
        const a = [p.kps[15], p.kps[16]].filter((k): k is [number, number, number] => !!k && k[2] >= 0.3);
        if (a.length < 2) continue;
        const y = Math.max(a[0]![1], a[1]![1]);
        if (!best || y > best.y) best = { t, y, feet: a.map(([x, yy]) => ({ x, y: yy })) };
      }
    }
    return best && { t: best.t, feet: best.feet };
  }

  /**
   * §4.1 (karar 2026-12-15): yay görünüyorsa çizgiye göre (kalibrasyonsuz). Ayak yayın görülmeyen kısmındaysa
   * ve pota altı kalibrasyonu varsa mesafeye göre; ikisi de yoksa karar yok.
   */
  private decidePoints(tp: NonNullable<EngineConfig['threePoint']>):
    { points: 2 | 3 | null; method: 'line' | 'distance'; distanceM?: number; bandM?: number } | null {
    const c = this.calib;
    if (!c || !this.shotFeetPx.length) return null;
    if (c.threeArc) {
      const band = (tp.lineBandPx ?? 8) * (c.imageHeight / 1080);
      const l = decidePointsByLine(this.shotFeetPx, c.threeArc, band);
      if (l && (l.reason !== 'outside_coverage' || !c.court)) return { points: l.points, method: 'line' };
    }
    if (c.court) {
      const d = decidePointsByDistance(this.shotFeetPx, c.court, tp);
      return d ? { points: d.points, method: 'distance', distanceM: d.distanceM, bandM: d.bandM } : null;
    }
    return null;
  }

  /**
   * Şutörün pozları [tRel − beforeMs, tRel + afterMs]: bırakıştaki oyuncu kutusuyla eşleşen poz, oradan zamanda
   * geri/ileri en yakın kutu merkeziyle zincirlenir.
   */
  private shooterPoses(rel: { t: number; box: Box }, beforeMs: number, afterMs: number): PoseFrame[] {
    const cx = (b: Box) => (b.x1 + b.x2) / 2, cy = (b: Box) => (b.y1 + b.y2) / 2;
    const span = this.poses.filter(([pt]) => pt >= rel.t - beforeMs && pt <= rel.t + afterMs);
    if (!span.length) return [];
    // Başlangıç: bırakışa en yakın karede bırakış kutusuna en yakın poz
    let i0 = 0;
    for (let i = 1; i < span.length; i++) if (Math.abs(span[i]![0] - rel.t) < Math.abs(span[i0]![0] - rel.t)) i0 = i;
    const w = rel.box.x2 - rel.box.x1;
    const pick = (ps: Pose[], ref: Box) => {
      let b: Pose | undefined, bd = Infinity;
      for (const p of ps) {
        const d = Math.hypot(cx(p.box) - cx(ref), cy(p.box) - cy(ref));
        if (d < bd) { bd = d; b = p; }
      }
      return b && bd <= 0.6 * Math.max(w, ref.x2 - ref.x1) ? b : undefined;
    };
    const first = pick(span[i0]![1], rel.box);
    if (!first) return [];
    const chain: PoseFrame[] = [{ t: span[i0]![0], kps: first.kps }];
    for (const dir of [-1, 1]) {
      let ref = first.box;
      for (let i = i0 + dir; i >= 0 && i < span.length; i += dir) {
        const p = pick(span[i]![1], ref);
        if (!p) continue;
        ref = p.box;
        chain.push({ t: span[i]![0], kps: p.kps });
      }
    }
    return chain.sort((a, b) => a.t - b.t);
  }

  /** §4.4 şut formu hataları (yalnız sıçrayarak atış ve serbest atış). */
  private form(t: number, shotType: ShotType): Pick<ShotEvent, 'form' | 'formInfo'> {
    if ((shotType !== 'jump_shot' && shotType !== 'free_throw') || !this.poses.length) return {};
    const rel = this.findRelease(Math.min(t, this.lastBallT, this.tAbove));
    if (!rel) return {};
    const cfg = { ...DEFAULT_FORM, ...this.cfg.form };
    const chain = this.shooterPoses(rel, cfg.windowMs + 100, cfg.releaseMaxGapMs);
    if (!chain.length) return {};
    const r = analyzeForm(chain, { t: rel.t, x: rel.x, y: rel.y, w: rel.w }, cfg);
    if (r.info.frames < cfg.minFrames) return {};
    return { form: r.errors, formInfo: r.info };
  }

  /** Bırakma açısı, hızı, yüksekliği ve süresi (yalnız sıçrayarak atış ve serbest atış). */
  private releaseInfo(t: number, shotType: ShotType): Pick<ShotEvent, 'release'> {
    if ((shotType !== 'jump_shot' && shotType !== 'free_throw') || !this.rim || !this.calib) return {};
    const rel = this.findRelease(Math.min(t, this.lastBallT, this.tAbove));
    if (!rel) return {};
    const court = this.calib.court;
    const rc = { ...DEFAULT_RELEASE, ...this.cfg.release };
    let distanceM = court && this.shotFeetPx.length
      ? Math.min(...this.shotFeetPx.map((p) => { const g = applyHomography(court.H, p); return Math.hypot(g.x, g.y); }))
      : undefined;
    let distanceSource: 'court' | 'free_throw_line' | undefined = distanceM !== undefined ? 'court' : undefined;
    if (distanceM === undefined && this.opts.mode === 'free_throw') { distanceM = rc.freeThrowDistM; distanceSource = 'free_throw_line'; }
    // Bilek yüksekliği (iki bileğin görüneninin ortalaması); dip toleransı gövde boyunun %15'i
    const wrists: { t: number; y: number }[] = [];
    const torso: number[] = [];
    for (const p of this.shooterPoses(rel, rc.gatherMaxMs + 100, 0)) {
      const ws = [p.kps[9], p.kps[10]].filter((k): k is [number, number, number] => !!k && k[2] >= 0.3);
      if (ws.length) wrists.push({ t: p.t, y: ws.reduce((a, k) => a + k[1], 0) / ws.length });
      const sh = p.kps[6], hp = p.kps[12];
      if (sh && hp && sh[2] >= 0.3 && hp[2] >= 0.3) torso.push(Math.abs(hp[1] - sh[1]));
    }
    torso.sort((a, b) => a - b);
    const wristTolPx = torso.length ? 0.15 * torso[Math.floor(torso.length / 2)]! : undefined;
    const r = releaseMetrics(this.trail.points(rel.t - 2500), rel, this.rim, this.shotFeetPx,
      { distanceM, distanceSource, focalPx: this.opts.focalPx, imageW: this.calib.imageWidth, imageH: this.calib.imageHeight,
        ...(wrists.length && wristTolPx ? { wrists, wristTolPx } : {}) }, rc);
    return Object.keys(r).length ? { release: r } : {};
  }

  /** Şutun izi: bırakıştan (bulunamazsa çembere çıkıştan 1 sn önce) sonuca kadar, boşluklar dolu. */
  private shotTrail(t: number): TrailPoint[] {
    const rel = this.findRelease(Math.min(t, this.lastBallT, this.tAbove));
    const from = rel ? rel.t : this.tAbove - 1000;
    return this.trail.points(from).filter((p) => p.t <= t).map((p) => ({ ...p, x: Math.round(p.x), y: Math.round(p.y), w: Math.round(p.w) }));
  }

  /** §4.2: şut konumu, saha kalibrasyonundan (pota altı ya da yay). */
  private position(): Pick<ShotEvent, 'position'> {
    const court = this.calib?.court;
    if (!court || !this.cfg.positions || !this.shotFeetPx.length) return {};
    const d = decidePosition(this.shotFeetPx.map((p) => applyHomography(court.H, p)), this.cfg.positions);
    return d ? { position: { code: d.position, angleDeg: d.angleDeg, distanceM: d.distanceM, source: court.source ?? 'under_rim' } } : {};
  }

  private resolve(t: number, crossedInside: boolean, conf: number, amb: Ambiguity[]): ShotEvent {
    const st = this.shotType(t);
    const shotType: ShotType = st.type;
    const pd = shotType === 'free_throw' || !this.cfg.threePoint ? null : this.decidePoints(this.cfg.threePoint);
    const z = classifyZone(this.shotFeet, shotType, this.cfg, this.shotLine);
    // §5: basket kararı belirsizse ıska.
    const made = crossedInside && conf >= this.cfg.made.minConfidence;
    const ambiguity = [...amb, ...z.ambiguity];
    let valid = z.valid;
    let violation = z.violation;
    if (valid && z.zone && this.opts.allowedZones && !this.opts.allowedZones.includes(z.zone)) {
      valid = false;
      violation = 'zone_not_allowed';
    }
    const pts = this.track.slice(-40).map(([t, x, y]) => [t, x, y] as [number, number, number]);
    const ev: ShotEvent = {
      t,
      shotType,
      zone: z.zone,
      valid,
      ...(violation ? { violation } : {}),
      made,
      // conf.made = basket olma olasılığı (0-1). player: oyuncu kilidi P5'te gelecek.
      conf: { made: crossedInside ? conf : 1 - conf, zone: z.conf, player: 1 },
      line: z.line,
      ...(pd ? {
        points: pd.points,
        pointsMethod: pd.method,
        ...(pd.distanceM !== undefined ? { distanceM: Math.round(pd.distanceM * 100) / 100 } : {}),
        ...(pd.bandM !== undefined ? { bandM: Math.round(pd.bandM * 100) / 100 } : {}),
      } : {}),
      ...(ambiguity.length ? { ambiguity } : {}),
      feet: this.shotFeet,
      ...(this.shotFeetPx.length ? { shooter: { t: this.shotFeetT, feetPx: this.shotFeetPx } } : {}),
      ...this.position(),
      ...(st.info ? { shotTypeInfo: st.info } : {}),
      ...this.form(t, shotType),
      ...this.releaseInfo(t, shotType),
      trail: this.shotTrail(t),
      track: { pts, parabola: fitParabola(pts) },
    };
    this.stats.shots++;
    if (ambiguity.length) this.stats.ambiguous++;
    this.phase = 'idle';
    this.track = [];
    this.cooldownUntil = t + this.cfg.shot.cooldownMs;
    return ev;
  }

  private reset(): void {
    this.phase = 'idle';
    this.track = [];
    this.trail.reset();
  }
}
