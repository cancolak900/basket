/* eslint-disable @typescript-eslint/array-type -- hoopsight kod stili */
// OTOMATİK KOPYA: hoopsight/engine/src/engine.ts @ 927d7d4. Elle düzenlemeyin; tools/app/sync_engine.sh ile güncelleyin.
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
import { classifyMiss, DEFAULT_MISS } from './miss';
import type { DecisionRule, FormSkip, ReleaseDiag, ShotDebug } from './debuglog';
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
  /** Her şut olayına hata kaydı (`debug`) ekle (canlı site, çevrimdışı ölçüm, hata raporu). */
  debug?: boolean;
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
  /** Şut tepe görülmeden başladı (yükselen top kayboldu, çember içinde geri geldi). */
  private gapEntry = false;
  /** Bu şutta bırakış pozdan bulunduysa (form da onu kullanır). */
  private poseRel?: { t: number; x: number; y: number; w: number; box?: Box };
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
  private shotFeetSrc: ShotDebug['inputs']['feet'] = 'none';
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
    this.trackRim(this.rimForTrack(f.detections, classes.rim, minScore.rim));

    this.trail.push(f.t, f.detections);
    const ball = this.pickBall(f);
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
  /**
   * Karar izine girecek top: en yüksek skorlu tespit; ancak çemberin yakınında düşük skorlu (< suspectScore) ve çembere
   * göre boyutu uyumsuz (top/çember genişliği suspectRimRatio aralığı dışında; gerçek ≈ 0,53) tespit sahte sayılır:
   * top fileye girince ya da kadraj dışındayken çemberin yanında beliren büyük sahte tespit (warmup 496,9 ve 543,1 sn).
   * Top uzaktan gelirken boyutu değişir (kameraya yakın bırakış büyük), bu yüzden karşılaştırma izle değil çemberle.
   * Aynı karede uyan başka tespit varsa o alınır.
   */
  private pickBall(f: FrameInput): Detection | undefined {
    const { classes, minScore } = this.cfg.detector;
    const m = this.cfg.made;
    const cands = f.detections.filter((d) => d.cls === classes.ball && d.score >= minScore.ball).sort((a, b) => b.score - a.score);
    const rim = this.rim;
    if (!rim) return cands[0];
    const w = rim.x2 - rim.x1, cx = (rim.x1 + rim.x2) / 2, cy = (rim.y1 + rim.y2) / 2;
    // Eski yapılandırmada alanlar yoksa varsayılan (uygulamanın engine.json kopyası, tarayıcı önbelleği)
    const suspectScore = m.suspectScore ?? 0.5;
    const [rMin, rMax] = m.suspectRimRatio ?? [0.35, 0.7];
    const fits = (d: Detection) => {
      if (d.score >= suspectScore) return true;
      const x = (d.x1 + d.x2) / 2, y = (d.y1 + d.y2) / 2;
      if (Math.abs(x - cx) > 3 * w || Math.abs(y - cy) > 2 * w) return true; // çemberden uzak: derinlik bilinmez
      const r = (d.x2 - d.x1) / w;
      return r >= rMin && r <= rMax;
    };
    return cands.find(fits);
  }

  /**
   * Takip için çember tespiti: izlenen çembere yakın (ve boyutu uyumlu) olan varsa o, yoksa en yüksek skorlu.
   * Karede başka potalar varken en yüksek skorluyu almak, o pota 8 kare üst üste önde olunca motoru oraya atlatıyordu.
   */
  private rimForTrack(dets: Detection[], cls: string, minScore: number): Detection | undefined {
    const r = this.rim;
    if (!r) return best(dets, cls, minScore);
    const w = r.x2 - r.x1, maxD = this.cfg.rimTrack.maxShift * w;
    let near: Detection | undefined;
    for (const d of dets) {
      if (d.cls !== cls || d.score < minScore) continue;
      const dw = d.x2 - d.x1;
      if (dw <= 0.5 * w || dw >= 2 * w) continue;
      if (Math.hypot((d.x1 + d.x2 - r.x1 - r.x2) / 2, (d.y1 + d.y2 - r.y1 - r.y2) / 2) > maxD) continue;
      if (!near || d.score > near.score) near = d;
    }
    return near ?? best(dets, cls, minScore);
  }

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

    const inside = (p: [number, number, number, number], m = 0.1) => p[1] > rim.x1 + m * w && p[1] < rim.x2 - m * w;
    const rimDepth = (p: [number, number, number, number]) => p[3] >= 0.35 * w && p[3] <= 0.8 * w; // top çember derinliğinde
    if (this.phase === 'idle') {
      if (f.t < this.cooldownUntil) return [];
      const enter = (tAbove: number) => {
        this.phase = 'above';
        this.tAbove = tAbove;
        this.gapEntry = false;
        this.netMax = 0;
        this.shotFeet = this.feetCourt.slice();
        this.shotFeetT = f.t;
        this.shotFeetSrc = 'none';
        if (this.feetPx.length) this.shotFeetSrc = 'input';
        this.shotFeetPx = this.feetPx.length ? this.feetPx.slice() : this.shooterFeetFromBoxes();
        this.shotLine = f.lineObservation;
      };
      if (last && last[0] === f.t && last[2] < rim.y1 && Math.abs(last[1] - cx) < 1.5 * w) { enter(f.t); return []; }
      // Tepe görülmedi: top çember hizasına yükselirken kayboldu (300–1500 ms) ve çemberin içinde, halka hizasında geri
      // geldi. Yükselen top aynı yükseklikte bu kadar sonra görülüyorsa inmektedir; çember içindeyse yukarıdan gelmiştir
      // (dondon 114,1 sn). Çemberin üstüne sanal bir nokta konur, geçiş her zamanki gibi hesaplanır.
      const p0 = okTrack[okTrack.length - 2], pp = okTrack[okTrack.length - 3];
      if (last && last[0] === f.t && p0 && pp && f.t - p0[0] >= 300 && f.t - p0[0] <= 1500 && p0[2] < pp[2] &&
          Math.abs(p0[1] - cx) < 2 * w && p0[2] < rim.y2 + 1.5 * w && inside(last) && rimDepth(last) &&
          last[2] >= rim.y1 - 0.3 * w && last[2] <= rim.y2 + 0.5 * w && last[2] >= p0[2] - 1.5 * w) {
        enter(p0[0]);
        this.gapEntry = true;
        const v: [number, number, number, number] = [(p0[0] + f.t) / 2, last[1], rim.y1 - 0.5 * w, last[3]];
        this.track.splice(this.track.length - 1, 0, v);
        okTrack.splice(okTrack.length - 1, 0, v);
      } else return [];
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
    if (f.t - this.tAbove > m.rimTimeoutMs) return [this.resolve(f.t, false, 0.5, ['rim_depth'], 'rim_timeout')];
    // Yüksek atışta top kısa süre kadraj/kırpıntı dışına çıkar; bu süre kadar beklenir.
    if (f.t - this.lastBallT > m.ballLostMs) {
      const [p, q] = [okTrack[okTrack.length - 1], okTrack[okTrack.length - 2]];
      return throughNet(p, q) ? [this.resolve(f.t, true, netConf(), [], 'net_after_lost')] : [this.resolve(f.t, false, 0.5, ['ball_lost'], 'ball_lost')];
    }
    if (!last || last[0] !== f.t) return [];
    const yMid = (rim.y1 + rim.y2) / 2;
    const prev = okTrack[okTrack.length - 2];
    if (prev && prev[2] < yMid && last[2] >= yMid && Math.hypot(last[1] - prev[1], last[2] - prev[2]) > m.maxJumpRim * w) {
      // Top görünmezken çok uzağa sıçramış (fileye girip yerde yeniden görülmüş): düz çizgiyle geçiş hesaplanmaz.
      // Yalnız iki ucu da çember genişliği içinde, çember derinliğinde ve sonraki nokta çemberin hemen altındaysa (top
      // filede görülmedi, fileden çıkınca yeniden bulundu; dondon 104,3 sn) geçiş her zamanki gibi hesaplanır.
      if (last[0] - prev[0] <= 700 && inside(prev, -0.5) && inside(last) && rimDepth(prev) && rimDepth(last) && last[2] <= rim.y2 + 2.5 * w) {
        const k = (yMid - prev[2]) / (last[2] - prev[2]);
        const xc = prev[1] + k * (last[1] - prev[1]);
        if (xc > rim.x1 && xc < rim.x2) {
          const conf = Math.abs(xc - cx) < 0.35 * w ? 0.9 : 0.6;
          return [this.resolve(f.t, true, conf, conf < this.cfg.made.minConfidence ? ['rim_depth'] : [], 'cross_gap', (xc - cx) / w)];
        }
      }
      const before = okTrack[okTrack.length - 3];
      return throughNet(prev, before) ? [this.resolve(f.t, true, netConf(), [], 'net_after_jump')] : [this.resolve(f.t, false, 0.5, ['ball_lost'], 'jump_lost')];
    }
    if (prev && prev[2] < yMid && last[2] >= yMid) {
      const k = (yMid - prev[2]) / (last[2] - prev[2]);
      const xCross = prev[1] + k * (last[1] - prev[1]);
      const inside = xCross > rim.x1 && xCross < rim.x2;
      const crossDx = (xCross - cx) / w;
      if (!inside) return [this.resolve(f.t, false, 0.9, [], 'cross_outside', crossDx)];
      // Kamera arkada: ön/arka çember derinliği ayırt edilemez (§2). Merkeze yakın geçiş daha güvenilir.
      const conf = Math.abs(xCross - cx) < 0.35 * w ? 0.9 : 0.6;
      return [this.resolve(f.t, true, conf, conf < this.cfg.made.minConfidence ? ['rim_depth'] : [], 'cross_inside', crossDx)];
    }
    return [];
  }

  /**
   * Bırakış: topun tMax'tan önce bir oyuncu kutusunun içinde son görüldüğü iz noktası ve o kutu. Top elde hiç
   * görülmediyse (güneşe karşı siluet: top gövdenin önünde koyu) yedek: uçuşun görülen ilk noktası ve şutörün poz
   * kutusu (`fromFlight`); asıl bırakış anı o zaman pozdan bulunur (releaseInfo).
   */
  private findRelease(tMax: number): { t: number; x: number; y: number; w: number; box: Box; fromFlight?: boolean; fromPose?: boolean } | undefined {
    // Oyuncular yalnız tam karede bulunur (5 Hz); kırpıntı karelerinde liste boş. En yakın dolu kare (±300 ms).
    // Önce güçlü oyuncu tespitleri (tüm iz boyunca), tutmazsa poz kutuları: geç bir anda poz kutusu, daha önceki
    // güçlü tespitin önüne geçmesin
    const near = <T,>(list: Array<[number, T[]]>, t: number) => {
      let bestI = -1;
      for (let i = 0; i < list.length; i++) {
        const [pt, bs] = list[i]!;
        if (bs.length && Math.abs(pt - t) <= 300 && (bestI < 0 || Math.abs(pt - t) < Math.abs(list[bestI]![0] - t))) bestI = i;
      }
      return bestI < 0 ? [] : list[bestI]![1];
    };
    const atPlayers = (t: number) => near(this.players, t);
    // Güçlü oyuncu tespiti yoksa (ör. güneşe karşı siluet: skor < minScore.player) pozun kutusu: çalıştırıcı pozu
    // zayıf tespitte ya da son pozun kutusunda da çalıştırır, poz ancak yeterli eklem güvenliyse gelir.
    const atPoses = (t: number) => near(this.poses, t).map((p) => p.box);
    for (const [at, fromPose] of [[atPlayers, false], [atPoses, true]] as const) {
      for (let i = this.track.length - 1; i >= 0; i--) {
        const [t, x, y, w] = this.track[i]!;
        if (t > tMax) continue;
        for (const b of at(t)) {
          const m = 0.15 * (b.x2 - b.x1);
          if (x > b.x1 - m && x < b.x2 + m && y > b.y1 - m && y < b.y2) return { t, x, y, w, box: b, ...(fromPose ? { fromPose: true } : {}) };
        }
      }
    }
    return this.releaseFromFlight(tMax);
  }

  /** findRelease yedeği: tMax'tan geriye kesintisiz yükselen uçuşun ilk görülen noktası, altındaki en yakın poz kutusu. */
  private releaseFromFlight(tMax: number): { t: number; x: number; y: number; w: number; box: Box; fromFlight: true } | undefined {
    // Sınırsız çağrı (ayak arama): şutun çemberin üstüne ilk çıktığı an
    if (!Number.isFinite(tMax)) tMax = this.tAbove;
    if (!tMax || !this.poses.length) return undefined;
    // tMax'a en yakın noktanın kesintisiz parçasının başı (top yükselişte hiç görülmemiş olabilir: iz tepede başlar)
    const pts = this.trail.points(tMax - 2000).filter((p) => !p.filled && p.t <= tMax + 1500);
    if (pts.length < 3) return undefined;
    let k = 0;
    for (let i = 1; i < pts.length; i++) if (Math.abs(pts[i]!.t - tMax) < Math.abs(pts[k]!.t - tMax)) k = i;
    while (k > 0 && pts[k - 1]!.t >= pts[k]!.t - 250 && pts[k - 1]!.y >= pts[k]!.y - 0.5 * pts[k]!.w) k--;
    const p0 = pts[k]!;
    let box: Box | undefined, bestDt = Infinity;
    for (const [pt, ps] of this.poses) {
      if (pt < p0.t - 1500 || pt > p0.t) continue;
      for (const p of ps) {
        const b = p.box, bw = b.x2 - b.x1, bh = b.y2 - b.y1;
        const dx = Math.max(0, b.x1 - p0.x, p0.x - b.x2);
        // Top şutörün üstünde ya da yanında görülmeye başlar (yükseliş görülmediyse tepede: yatayda boy kadar uzakta olabilir)
        if (dx > Math.max(1.5 * bw, bh) || b.y2 < p0.y) continue;
        if (p0.t - pt < bestDt) { bestDt = p0.t - pt; box = b; }
      }
    }
    // t: ilk noktanın hemen öncesi (pozdan bırakış ilk uçuş noktasını bırakıştan sonra arar)
    return box ? { t: p0.t - 1, x: p0.x, y: p0.y, w: p0.w, box, fromFlight: true } : undefined;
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
    // Yedek bırakışlar (güçlü oyuncu tespiti yok: poz kutusu ya da uçuştan) türde kullanılmaz: turnike kuralı oyuncu
    // kutusunun çembere göre boyuna bakar; zayıf tespitli sahnelerde (ör. kamera çemberin altında) yanılır
    const r0 = this.findRelease(Math.min(tArr, this.tAbove));
    const rel = r0?.fromFlight || r0?.fromPose ? undefined : r0;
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
    this.shotFeetSrc = 'box';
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
    if (ank) { this.shotFeetT = ank.t; this.shotFeetSrc = 'ankles'; return ank.feet; }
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
  private form(t: number, shotType: ShotType, diag: ShotDebug['form'] = {}, poseRel?: { t: number; x: number; y: number; w: number; box?: Box }): Pick<ShotEvent, 'form' | 'formInfo'> {
    const skip = (why: FormSkip) => { diag.skip = why; return {}; };
    if (shotType !== 'jump_shot' && shotType !== 'free_throw') return skip('not_jump_shot');
    if (!this.poses.length) return skip('no_poses');
    const rel = this.findRelease(Math.min(t, this.lastBallT, this.tAbove));
    if (!rel) return skip('no_release');
    const cfg = { ...DEFAULT_FORM, ...this.cfg.form };
    // Bırakış pozdan bulunduysa (top yükselişte görülmedi; topun bırakış noktası yanlış) form da o ana göre
    const at = poseRel ? { t: poseRel.t, x: poseRel.x, y: poseRel.y, w: poseRel.w } : { t: rel.t, x: rel.x, y: rel.y, w: rel.w };
    const chain = this.shooterPoses({ t: at.t, box: poseRel?.box ?? rel.box }, cfg.windowMs + 100 + Math.max(0, rel.t - at.t), cfg.releaseMaxGapMs + Math.max(0, at.t - rel.t));
    if (!chain.length) return skip('no_shooter_chain');
    const r = analyzeForm(chain, at, cfg);
    diag.frames = r.info.frames;
    diag.unknown = r.info.unknown;
    if (r.info.frames < cfg.minFrames) return skip('too_few_frames');
    return { form: r.errors, formInfo: r.info };
  }

  /** Bırakma açısı, hızı, yüksekliği ve süresi (yalnız sıçrayarak atış ve serbest atış). */
  private releaseInfo(t: number, shotType: ShotType, diag: ReleaseDiag = {}): Pick<ShotEvent, 'release'> {
    if (shotType !== 'jump_shot' && shotType !== 'free_throw') { diag.skip = 'not_jump_shot'; return {}; }
    if (!this.rim || !this.calib) { diag.skip = 'no_calibration'; return {}; }
    const rel = this.findRelease(Math.min(t, this.lastBallT, this.tAbove));
    if (!rel) { diag.skip = 'no_release'; return {}; }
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
    const o = { distanceM, distanceSource, focalPx: this.opts.focalPx, imageW: this.calib.imageWidth, imageH: this.calib.imageHeight,
      ...(wrists.length && wristTolPx ? { wrists, wristTolPx } : {}) };
    // Bırakış uçuştan (top elde görülmedi): izden ölçmek bırakışı geç ve yüksek alır, doğrudan pozdan
    let r = rel.fromFlight ? {} : releaseMetrics(this.trail.points(rel.t - 2500), rel, this.rim, this.shotFeetPx, o, rc, diag);
    if (rel.fromFlight) diag.skip = 'release_jump';
    // Top bırakıştan hemen sonra kadraj dışına çıktıysa (yükseliş görülmedi) bırakış pozdan: atış bileğinin en yüksek anı
    if (diag.skip === 'release_jump') {
      const pr = this.poseRelease(rel, rc.gatherMaxMs);
      if (pr) {
        this.poseRel = pr.rel;
        const d2: ReleaseDiag = { relSource: 'pose' };
        const r2 = releaseMetrics([{ ...pr.rel }, ...pr.flight], pr.rel, this.rim, this.shotFeetPx, { ...o, relFromPose: true }, rc, d2);
        if (Object.keys(r2).length) { r = r2; Object.assign(diag, { ...d2, skip: d2.skip }); if (!d2.skip) delete diag.skip; }
        else Object.assign(diag, { relSource: 'pose', poseSkip: d2.skip });
      }
    }
    return Object.keys(r).length ? { release: r } : {};
  }

  /**
   * Pozdan bırakış: topun çember üstündeki ilk uçuş noktasından önceki 1,5 sn'de atış elinin bileği en yüksekteyken
   * (omuzun üstünde). Top genişliği: o andan önceki 1,2 sn'de şutörün kutusundaki top noktalarının ortancası.
   */
  private poseRelease(rel: { t: number; box: Box }, gatherMaxMs: number):
    { rel: { t: number; x: number; y: number; w: number; box?: Box }; flight: TrailPoint[] } | undefined {
    const rim = this.rim!;
    const pts = this.trail.points(rel.t - gatherMaxMs - 1500);
    const firstFlight = pts.find((p) => p.t > rel.t && p.y < rim.y1 && !p.filled);
    if (!firstFlight) return undefined;
    const chain = this.shooterPoses(rel, gatherMaxMs + 1500, Math.max(0, firstFlight.t - rel.t));
    let best: { t: number; x: number; y: number; box?: Box } | undefined;
    for (const p of chain) {
      if (p.t < firstFlight.t - 1500 || p.t > firstFlight.t) continue;
      const sh = [p.kps[5], p.kps[6]].filter((k): k is [number, number, number] => !!k && k[2] >= 0.3);
      const ws = [p.kps[9], p.kps[10]].filter((k): k is [number, number, number] => !!k && k[2] >= 0.3);
      if (!sh.length || !ws.length) continue;
      const top = ws.reduce((a, k) => (k[1] < a[1] ? k : a));
      if (top[1] >= Math.min(...sh.map((k) => k[1]))) continue; // bilek omuzun üstünde değil
      if (!best || top[1] < best.y) {
        const ok = p.kps.filter((k) => k[2] >= 0.3);
        const box = { x1: Math.min(...ok.map((k) => k[0])), y1: Math.min(...ok.map((k) => k[1])), x2: Math.max(...ok.map((k) => k[0])), y2: Math.max(...ok.map((k) => k[1])) };
        best = { t: p.t, x: top[0], y: top[1], box };
      }
    }
    if (!best) return undefined;
    const bx = rel.box, m = 0.3 * (bx.x2 - bx.x1);
    const ws = pts.filter((p) => !p.filled && p.t >= best!.t - 1200 && p.t <= best!.t && p.x > bx.x1 - m && p.x < bx.x2 + m)
      .map((p) => p.w).sort((a, b) => a - b);
    // Top elde görülmediyse (siluet) genişlik uçuşun ilk noktalarından
    const fw = ws.length < 2 ? pts.filter((p) => !p.filled && p.t >= firstFlight.t - 600 && p.t <= firstFlight.t + 300).map((p) => p.w).sort((a, b) => a - b) : ws;
    if (fw.length < 2) return undefined;
    const w = fw[Math.floor(fw.length / 2)]!;
    return { rel: { t: best.t, x: best.x, y: best.y - 0.5 * w, w, box: best.box }, flight: pts.filter((p) => p.t >= firstFlight.t) };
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

  private resolve(t: number, crossedInside: boolean, conf: number, amb: Ambiguity[], rule: DecisionRule, crossDx?: number): ShotEvent {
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
    const relDiag: ReleaseDiag = {};
    const formDiag: ShotDebug['form'] = {};
    this.poseRel = undefined;
    const relPart = this.releaseInfo(t, shotType, relDiag); // önce: pozdan bırakış formda da kullanılır
    const formPart = this.form(t, shotType, formDiag, this.poseRel);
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
      ...formPart,
      ...relPart,
      trail: this.shotTrail(t),
      track: { pts, parabola: fitParabola(pts) },
    };
    // Iskanın nedeni; içinden geçip güveni düşük kalanlar (belirsiz) için neden verilmez
    if (!made) ev.miss = crossedInside ? { kind: 'unknown', conf: 0 } : classifyMiss(ev.trail!, this.rim!, { ...DEFAULT_MISS, ...this.cfg.miss });
    if (this.opts.debug) ev.debug = this.debugLog(t, rule, crossDx, relDiag, formDiag);
    this.stats.shots++;
    if (ambiguity.length) this.stats.ambiguous++;
    this.phase = 'idle';
    this.track = [];
    this.cooldownUntil = t + this.cfg.shot.cooldownMs;
    return ev;
  }

  private debugLog(t: number, rule: DecisionRule, crossDx: number | undefined, release: ReleaseDiag, form: ShotDebug['form']): ShotDebug {
    const rim = this.rim!;
    const w = rim.x2 - rim.x1;
    const m = this.cfg.made;
    const r2 = (x: number) => Math.round(x * 100) / 100;
    const from = this.tAbove - this.cfg.shot.windowMs;
    return {
      decision: {
        rule, ...(this.gapEntry ? { gapEntry: true } : {}), rimW: Math.round(w), rim: { x1: Math.round(rim.x1), y1: Math.round(rim.y1), x2: Math.round(rim.x2), y2: Math.round(rim.y2) },
        ...(crossDx !== undefined ? { crossDx: r2(crossDx) } : {}),
        netMax: r2(this.netMax), netMotionMin: m.netMotionMin,
        aboveMs: Math.round(t - this.tAbove), lostMs: Math.round(t - this.lastBallT),
        minConfidence: m.minConfidence, rimTimeoutMs: m.rimTimeoutMs, ballLostMs: m.ballLostMs,
        trackPts: this.track.length, trackPtsOk: this.track.filter((p) => p[3] <= m.maxBallRimRatio * w).length,
      },
      release,
      form,
      inputs: {
        poseFrames: this.poses.filter(([pt]) => pt >= from && pt <= t).length,
        playerFrames: this.players.filter(([pt, bs]) => pt >= from && pt <= t && bs.length).length,
        feet: this.shotFeetSrc,
      },
    };
  }

  private reset(): void {
    this.phase = 'idle';
    this.track = [];
    this.trail.reset();
  }
}
