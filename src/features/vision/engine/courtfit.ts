// OTOMATİK KOPYA: hoopsight/engine/src/courtfit.ts @ e4a6902. Elle düzenlemeyin; tools/app/sync_engine.sh ile güncelleyin.
// Saha yönü (brief §4.2 konumlar için): kalibrasyon potanın zemin noktasını ve ölçeği verir ama sahanın eksenini
// (dip çizgiye dik yön) bilmez; varsayılan "kamera eksen üzerinde". Kamera yandaysa konum açıları kayar.
// Çözüm: zemindeki çizgi pikselleri (yay aramasındaki maske) saha düzlemine taşınır; düz saha çizgilerinden
// oluşan şablon (boyalı alan, serbest atış çizgisi ve yuvarlağı, dip çizgi, köşe düzlükleri) potanın etrafında
// döndürülür; en çok çizgi pikselini örten açı saha eksenidir. Yay dönmeyle değişmediği için hesaba katılmaz.

import type { CourtCalibration } from './calibration';
import type { Vec2 } from './types';

export type CourtFitOptions = {
  /** Şablona bu kadar yakın piksel örtülmüş sayılır (metre). */
  tolM?: number;
  /** Potaya bundan uzak pikseller kullanılmaz (metre). */
  maxDistM?: number;
};

export type CourtAxisFit = {
  cal: CourtCalibration;
  /** Saha ekseninin kamera yönüne göre dönüklüğü (derece, saha koordinatında). */
  rotDeg: number;
  /** En iyi açıda örtülen piksel payı ve açılar üzerindeki medyan pay (fark büyükse güvenilir). */
  score: number;
  medianScore: number;
};

// Şablon (FIBA, metre; saha koordinatı: orijin pota izdüşümü, +y sahaya doğru)
const BASE = -1.575, FT = 4.225, LANE = 2.45, CORNER_X = 6.6, CORNER_Y = 1.42;
type Seg = [number, number, number, number];
const SEGS: Seg[] = [
  [-7.5, BASE, 7.5, BASE], // dip çizgi
  [-LANE, BASE, -LANE, FT], [LANE, BASE, LANE, FT], [-LANE, FT, LANE, FT], // boyalı alan
  [-CORNER_X, BASE, -CORNER_X, CORNER_Y], [CORNER_X, BASE, CORNER_X, CORNER_Y], // köşe düzlükleri
];

const CELL = 0.05, X0 = -10, Y0 = -4, NX = 400, NY = 300;
let grid: { tol: number; g: Uint8Array } | null = null;

function templateGrid(tol: number): Uint8Array {
  if (grid && grid.tol === tol) return grid.g;
  const g = new Uint8Array(NX * NY);
  const r = Math.ceil(tol / CELL);
  const stamp = (x: number, y: number) => {
    const cx = Math.round((x - X0) / CELL), cy = Math.round((y - Y0) / CELL);
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy > r * r) continue;
      const ix = cx + dx, iy = cy + dy;
      if (ix >= 0 && iy >= 0 && ix < NX && iy < NY) g[iy * NX + ix] = 1;
    }
  };
  for (const [x1, y1, x2, y2] of SEGS) {
    const n = Math.ceil(Math.hypot(x2 - x1, y2 - y1) / (CELL / 2));
    for (let k = 0; k <= n; k++) stamp(x1 + ((x2 - x1) * k) / n, y1 + ((y2 - y1) * k) / n);
  }
  for (let k = 0; k < 720; k++) stamp(1.8 * Math.cos((k * Math.PI) / 360), FT + 1.8 * Math.sin((k * Math.PI) / 360)); // FT yuvarlağı
  grid = { tol, g };
  return g;
}

function toCourt(H: number[], x: number, y: number): Vec2 | null {
  const w = H[6]! * x + H[7]! * y + H[8]!;
  if (Math.abs(w) < 1e-12) return null;
  return { x: (H[0]! * x + H[1]! * y + H[2]!) / w, y: (H[3]! * x + H[4]! * y + H[5]!) / w };
}

/**
 * Çizgi pikselleri (görüntü, kalibrasyonla aynı ölçek) -> saha ekseni. Dönen kalibrasyonda H sahaya göre döndürülmüştür.
 * Yeterli piksel yoksa null.
 */
export function fitCourtAxis(cal: CourtCalibration, xs: number[], ys: number[], opts: CourtFitOptions = {}): CourtAxisFit | null {
  const tol = opts.tolM ?? 0.12, maxD = opts.maxDistM ?? 10;
  const g = templateGrid(tol);
  const R = cal.arcRadiusM;
  const px: number[] = [], py: number[] = [];
  for (let k = 0; k < xs.length; k++) {
    const w = cal.H[6]! * xs[k]! + cal.H[7]! * ys[k]! + cal.H[8]!;
    if (!(w > 0)) continue; // ufkun üstü (calibration.ts: zemin ışınında w = −d.z > 0)
    const p = toCourt(cal.H, xs[k]!, ys[k]!);
    if (!p) continue;
    const d = Math.hypot(p.x, p.y);
    if (d > maxD || (R !== undefined && Math.abs(d - R) < 0.3)) continue; // yay dönmeyle değişmez
    px.push(p.x); py.push(p.y);
  }
  if (px.length < 50) return null;
  const scoreAt = (deg: number) => {
    const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
    let n = 0;
    for (let k = 0; k < px.length; k++) {
      const x = c * px[k]! - s * py[k]!, y = s * px[k]! + c * py[k]!;
      const ix = Math.round((x - X0) / CELL), iy = Math.round((y - Y0) / CELL);
      if (ix >= 0 && iy >= 0 && ix < NX && iy < NY && g[iy * NX + ix]) n++;
    }
    return n / px.length;
  };
  const all: number[] = [];
  let best = 0, bestS = -1;
  for (let d = -180; d < 180; d += 1) { const sc = scoreAt(d); all.push(sc); if (sc > bestS) { bestS = sc; best = d; } }
  for (let d = best - 1; d <= best + 1; d += 0.2) { const sc = scoreAt(d); if (sc > bestS) { bestS = sc; best = d; } }
  all.sort((p, q) => p - q);
  const c = Math.cos((best * Math.PI) / 180), s = Math.sin((best * Math.PI) / 180);
  const Hm = cal.H;
  const H = [
    c * Hm[0]! - s * Hm[3]!, c * Hm[1]! - s * Hm[4]!, c * Hm[2]! - s * Hm[5]!,
    s * Hm[0]! + c * Hm[3]!, s * Hm[1]! + c * Hm[4]!, s * Hm[2]! + c * Hm[5]!,
    Hm[6]!, Hm[7]!, Hm[8]!,
  ];
  return { cal: { ...cal, H }, rotDeg: Math.round(best * 10) / 10, score: bestS, medianScore: all[all.length >> 1]! };
}
