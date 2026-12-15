/* eslint-disable @typescript-eslint/array-type -- hoopsight kod stili */
// OTOMATİK KOPYA: hoopsight/engine/src/balltrack.ts @ 49d5d19. Elle düzenlemeyin; tools/app/sync_engine.sh ile güncelleyin.
// Top izi (yol haritası: "Topun gidişini gösterme"; Ball AI tarzı iz). Kare kare takip + kayıp kare doldurma.
//
// Takip: her karede en yüksek skorlu top değil, beklenen yere en yakın top seçilir. Beklenen yer son windowMs
// içindeki gözlemlere oturtulan zaman polinomundan (x ve y ikinci derece: atışta yerçekimi, görüntüde de parabol)
// bulunur; bu, sabit ivmeli Kalman süzgecinin pencereli karşılığıdır ve ölçek ayarı gerektirmez.
// Kapı (gate): gateBall × top genişliği + hızın getirdiği belirsizlik. Top maxGapMs görülmezse iz kopar.
// Doldurma: iki gözlem arasındaki boşluk (≤ maxGapMs) iki yandaki noktalara oturan parabolle doldurulur. Daha uzun
// boşluk ya da iki parça arası (top kadrajın üstünden çıktı, fileye girdi) yalnız iki yan aynı parabole oturuyorsa
// (artık ≤ yarım top) ve ≤ maxFlightGapMs ise doldurulur.

import type { Detection, Vec2 } from './types';

/** seg: iz parçası (top kaybolup başka yerde yeniden bulununca yeni parça; geçmiş silinmez). */
export type TrailPoint = { t: number; x: number; y: number; w: number; filled?: boolean; seg?: number };

export type BallTrailOptions = {
  /** Top bu kadar görülmezse iz kopar (ms). */
  maxGapMs?: number;
  /** Kapı yarıçapı: top genişliğinin katı. */
  gateBall?: number;
  /** Tahmin için kullanılan son gözlem penceresi (ms). */
  windowMs?: number;
  /** Saklanan iz uzunluğu (ms). */
  keepMs?: number;
  minScore?: number;
  /** Aynı uçuşa ait iki parça arası en uzun doldurma (ms). */
  maxFlightGapMs?: number;
};

const DEF: Required<BallTrailOptions> = { maxGapMs: 400, gateBall: 4, windowMs: 600, keepMs: 3000, minScore: 0.3, maxFlightGapMs: 1200 };

/** v(t) = a u² + b u + c, u = (t − t0) saniye; en küçük kareler. Nokta < 3 ise doğrusal ya da sabit. */
export function fitPoly(ts: number[], vs: number[], t0: number, deg = 2): [number, number, number] | null {
  const n = ts.length;
  if (!n) return null;
  const d = Math.min(deg, n - 1);
  if (d === 0) return [0, 0, vs[n - 1]!];
  // Normal denklemler (en çok 3x3)
  const k = d + 1;
  const A = new Array<number>(k * k).fill(0), B = new Array<number>(k).fill(0);
  for (let i = 0; i < n; i++) {
    const u = (ts[i]! - t0) / 1000;
    const p = [1, u, u * u];
    for (let r = 0; r < k; r++) { B[r]! += p[r]! * vs[i]!; for (let c = 0; c < k; c++) A[r * k + c]! += p[r]! * p[c]!; }
  }
  // Gauss eleme
  for (let c = 0; c < k; c++) {
    let piv = c;
    for (let r = c + 1; r < k; r++) if (Math.abs(A[r * k + c]!) > Math.abs(A[piv * k + c]!)) piv = r;
    if (Math.abs(A[piv * k + c]!) < 1e-12) return null;
    if (piv !== c) { for (let j = 0; j < k; j++) { const tmp = A[c * k + j]!; A[c * k + j] = A[piv * k + j]!; A[piv * k + j] = tmp; } const tb = B[c]!; B[c] = B[piv]!; B[piv] = tb; }
    for (let r = 0; r < k; r++) {
      if (r === c) continue;
      const f = A[r * k + c]! / A[c * k + c]!;
      for (let j = c; j < k; j++) A[r * k + j]! -= f * A[c * k + j]!;
      B[r]! -= f * B[c]!;
    }
  }
  const sol = B.map((b, i) => b / A[i * k + i]!);
  return d === 2 ? [sol[2]!, sol[1]!, sol[0]!] : d === 1 ? [0, sol[1]!, sol[0]!] : [0, 0, sol[0]!];
}

const evalPoly = (p: [number, number, number], t: number, t0: number) => { const u = (t - t0) / 1000; return p[0] * u * u + p[1] * u + p[2]; };

/** Noktalardan t anındaki konum tahmini (ikinci derece; hız düşükse ve az noktaysa doğrusal). */
export function predictAt(pts: TrailPoint[], t: number): Vec2 | null {
  if (!pts.length) return null;
  const t0 = pts[pts.length - 1]!.t;
  const ts = pts.map((p) => p.t);
  const deg = pts.length >= 5 ? 2 : 1;
  const px = fitPoly(ts, pts.map((p) => p.x), t0, deg), py = fitPoly(ts, pts.map((p) => p.y), t0, deg);
  if (!px || !py) return { x: pts[pts.length - 1]!.x, y: pts[pts.length - 1]!.y };
  return { x: evalPoly(px, t, t0), y: evalPoly(py, t, t0) };
}

export class BallTrail {
  private o: Required<BallTrailOptions>;
  private obs: TrailPoint[] = [];
  private frameMs = 33;
  private lastT = -Infinity;
  private seg = 0;

  constructor(opts: BallTrailOptions = {}) { this.o = { ...DEF, ...opts }; }

  reset(): void { this.obs = []; }

  /** Karedeki top tespitleri -> izle eşleşen gözlem (yoksa null). */
  push(t: number, dets: Detection[]): TrailPoint | null {
    if (Number.isFinite(this.lastT) && t > this.lastT) this.frameMs = 0.9 * this.frameMs + 0.1 * Math.min(200, t - this.lastT);
    this.lastT = t;
    const balls = dets.filter((d) => d.cls === 'ball' && d.score >= this.o.minScore);
    const last = this.obs[this.obs.length - 1];
    if (last && last.seg === this.seg && t - last.t > this.o.maxGapMs) this.seg++; // iz koptu: yeni parça
    while (this.obs.length && this.obs[0]!.t < t - this.o.keepMs) this.obs.shift();
    if (!balls.length) return null;
    let pick: Detection | undefined;
    const segPts = this.obs.filter((p) => p.seg === this.seg);
    const cur = segPts[segPts.length - 1];
    if (!cur) {
      for (const d of balls) if (!pick || d.score > pick.score) pick = d;
    } else {
      const recent = segPts.filter((p) => p.t >= t - this.o.windowMs);
      const pr = predictAt(recent.length ? recent : [cur], t) ?? cur;
      const dt = (t - cur.t) / 1000;
      // Hız belirsizliği: son iki gözlem arası hızın yarısı × geçen süre
      const prev = segPts[segPts.length - 2];
      const v = prev ? Math.hypot(cur.x - prev.x, cur.y - prev.y) / Math.max(1e-3, (cur.t - prev.t) / 1000) : 0;
      const gate = this.o.gateBall * cur.w + 0.5 * v * dt;
      let bestD = Infinity;
      for (const d of balls) {
        const c = { x: (d.x1 + d.x2) / 2, y: (d.y1 + d.y2) / 2 };
        const dd = Math.hypot(c.x - pr.x, c.y - pr.y);
        if (dd <= gate && dd < bestD) { bestD = dd; pick = d; }
      }
      if (!pick) {
        // Kapı dışında güçlü bir top: iz yanlış başlamış olabilir; uzun süredir eşleşme yoksa yeniden başlat
        if (t - cur.t > 2 * this.frameMs) {
          const strong = balls.reduce<Detection | undefined>((b, d) => (!b || d.score > b.score ? d : b), undefined)!;
          if (strong.score >= 0.6) { this.seg++; pick = strong; }
        }
        if (!pick) return null;
      }
    }
    if (!pick) return null;
    const p: TrailPoint = { t, x: (pick.x1 + pick.x2) / 2, y: (pick.y1 + pick.y2) / 2, w: pick.x2 - pick.x1, seg: this.seg };
    this.obs.push(p);
    return p;
  }

  /** Gözlemler (sinceT'den itibaren); boşluklar (1,5 kareden uzun, ≤ maxGapMs) parabolle doldurulmuş. */
  points(sinceT = -Infinity): TrailPoint[] {
    return fillGaps(this.obs.filter((p) => p.t >= sinceT), this.frameMs, this.o.maxGapMs, this.o.maxFlightGapMs);
  }

  /** Şu anki tahmin (çizimde topun kayıp olduğu kısa anlar için). */
  predict(t: number): Vec2 | null {
    const last = this.obs[this.obs.length - 1];
    if (!last || t - last.t > this.o.maxGapMs) return null;
    return predictAt(this.obs.filter((p) => p.seg === last.seg && p.t >= t - this.o.windowMs), t);
  }
}

/** Boşlukları iki yandaki (en çok 4'er) gözleme oturan parabolle doldurur (uzun ya da parçalar arası boşlukta parabol testiyle). */
export function fillGaps(obs: TrailPoint[], frameMs: number, maxGapMs: number, maxFlightGapMs = maxGapMs): TrailPoint[] {
  const out: TrailPoint[] = [];
  for (let i = 0; i < obs.length; i++) {
    const a = obs[i]!;
    out.push(a);
    const b = obs[i + 1];
    if (!b) break;
    const gap = b.t - a.t;
    if (gap <= 1.5 * frameMs) continue;
    const sameSeg = a.seg === b.seg;
    const long = !sameSeg || gap > maxGapMs;
    if (gap > (long ? maxFlightGapMs : maxGapMs)) continue;
    const before = obs.slice(Math.max(0, i - 3), i + 1).filter((p) => p.seg === a.seg);
    const after = obs.slice(i + 1, i + 5).filter((p) => p.seg === b.seg);
    if (long && (before.length < 3 || after.length < 3)) continue;
    const ctx = [...before, ...after];
    const t0 = a.t, ts = ctx.map((p) => p.t);
    const deg = ctx.length >= 5 ? 2 : 1;
    const px = fitPoly(ts, ctx.map((p) => p.x), t0, deg), py = fitPoly(ts, ctx.map((p) => p.y), t0, deg);
    if (!px || !py) continue;
    if (long) {
      // Aynı uçuş mu: iki yan tek parabole yarım top içinde oturmalı
      const res = Math.max(...ctx.map((p) => Math.hypot(evalPoly(px, p.t, t0) - p.x, evalPoly(py, p.t, t0) - p.y) / p.w));
      if (res > 0.5) continue;
    }
    for (let t = a.t + frameMs; t < b.t - 0.5 * frameMs; t += frameMs) {
      out.push({ t: Math.round(t), x: evalPoly(px, t, t0), y: evalPoly(py, t, t0), w: a.w + ((b.w - a.w) * (t - a.t)) / gap, filled: true });
    }
  }
  return out;
}
