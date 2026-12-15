// OTOMATİK KOPYA: hoopsight/engine/src/calibration.ts @ dd936d8. Elle düzenlemeyin; tools/app/sync_engine.sh ile güncelleyin.
// P4 saha kalibrasyonu (brief §4.0): çizgisiz, pota altı adımıyla.
//
// Bilinenler: çember zeminden RIM_HEIGHT_M yukarıda, çapı RIM_DIAMETER_M; kameranın odak uzaklığı (px);
// telefon eğimi ve yatırması (ivmeölçer; yoksa çember genişliğinden kestirilir).
// Girdi: çember merkezi (piksel), çemberin görünen genişliği (piksel), pota altındaki oyuncunun ayak noktası (piksel).
// Çıktı: kamera yüksekliği ve eğimi, görüntü -> saha (metre) homografisi, nokta başına mesafe belirsizliği.
//
// Kamera modeli: iğne deliği, bozulmasız. Dünya: X sağ, Y ileri (yatay), Z yukarı; kamera (0, 0, h).
// Saha koordinatı geometry.ts ile aynı: orijin = çember izdüşümü, +y = potadan kameraya doğru (sahaya doğru),
// +x = potaya bakan oyuncunun sağı. Sahanın gerçek yönü (dip çizgi) panyadan gelir; o gelene kadar +y kamera yönüdür.
// Bu yalnız açıları etkiler; 2/3 kararı (potaya mesafe) yönden bağımsızdır.

import type { Vec2 } from './types';

export const RIM_HEIGHT_M = 3.05;
/** Çemberin dış çapı (iç 45 cm + demir); dedektörün çember kutusu dışı kapsar. */
export const RIM_DIAMETER_M = 0.46;

export type Intrinsics = { f: number; cx: number; cy: number };

export type CalibInput = {
  intrinsics: Intrinsics;
  /** Çember halkasının merkezi (piksel). */
  rimCenter: Vec2;
  /** Çemberin görünen yatay genişliği (piksel). */
  rimWidthPx: number;
  /** Pota altında duran oyuncunun ayak noktası (piksel) = çemberin zemin izdüşümü. */
  origin: Vec2;
  /** Telefon yatırması (radyan, ivmeölçer). Yoksa 0. */
  rollRad?: number;
  /** Telefon eğimi (radyan, aşağı +, ivmeölçer). Verilirse çember genişliği yalnız doğrulamaya kalır. */
  pitchRad?: number;
};

export type CameraPose = { pitchRad: number; rollRad: number; heightM: number; f: number; cx: number; cy: number };

export type CourtCalibration = {
  pose: CameraPose;
  /** Görüntü pikseli -> saha metre (3x3, satır öncelikli). */
  H: number[];
  /** Orijinin dünya (kamera tabanlı) zemin koordinatı. */
  originWorld: Vec2;
  /** Pota altı noktası ile çember izdüşümü arasındaki uyumsuzluk (metre); büyükse kalibrasyon şüpheli. */
  residualM: number;
  /** Çember genişliğinden ölçülen ile pozdan beklenen çember derinliğinin oranı (1 = tutarlı). */
  rimRangeRatio: number;
};

type V3 = [number, number, number];

/** Kamera eksenleri dünyada: sağ, aşağı, ileri (optik eksen). */
function axes(pitch: number, roll: number): { x: V3; y: V3; z: V3 } {
  const s = Math.sin(pitch), c = Math.cos(pitch);
  const z: V3 = [0, c, -s];
  const x0: V3 = [1, 0, 0];
  const y0: V3 = [0, -s, -c];
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const x: V3 = [cr * x0[0] + sr * y0[0], cr * x0[1] + sr * y0[1], cr * x0[2] + sr * y0[2]];
  const y: V3 = [-sr * x0[0] + cr * y0[0], -sr * x0[1] + cr * y0[1], -sr * x0[2] + cr * y0[2]];
  return { x, y, z };
}

function ray(p: Vec2, pose: Omit<CameraPose, 'heightM'>): V3 {
  const { x, y, z } = axes(pose.pitchRad, pose.rollRad);
  const a = (p.x - pose.cx) / pose.f, b = (p.y - pose.cy) / pose.f;
  return [a * x[0] + b * y[0] + z[0], a * x[1] + b * y[1] + z[1], a * x[2] + b * y[2] + z[2]];
}

/** Pikselin zemindeki noktası (dünya X, Y). Ufkun üstündeyse null. */
export function groundPoint(p: Vec2, pose: CameraPose): Vec2 | null {
  const d = ray(p, pose);
  if (d[2] >= -1e-9) return null;
  const t = -pose.heightM / d[2];
  return { x: t * d[0], y: t * d[1] };
}

/** Görüntü -> dünya zemini homografisi: [X Y 1] ∝ diag(h, h, -1) · [x y z]ᵀ · K⁻¹ · [u v 1]. */
function imageToGroundH(pose: CameraPose): number[] {
  const { x, y, z } = axes(pose.pitchRad, pose.rollRad);
  const { f, cx, cy, heightM: h } = pose;
  // M = [x y z] · K⁻¹ (sütunlar: u, v, 1 katsayıları)
  const col = (i: 0 | 1 | 2): V3 => [x[i] / f, y[i] / f, z[i] - (x[i] * cx + y[i] * cy) / f];
  const r0 = col(0), r1 = col(1), r2 = col(2);
  return [h * r0[0], h * r0[1], h * r0[2], h * r1[0], h * r1[1], h * r1[2], -r2[0], -r2[1], -r2[2]];
}

function mul3(A: number[], B: number[]): number[] {
  const C: number[] = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) C[i * 3 + j]! += A[i * 3 + k]! * B[k * 3 + j]!;
  return C;
}

/** Dünya zemini -> saha: orijine taşı, +y kameraya bakacak şekilde döndür. */
function worldToCourt(o: Vec2): number[] {
  const n = Math.hypot(o.x, o.y) || 1;
  const fx = o.x / n, fy = o.y / n; // potaya bakan oyuncunun yönü (kameradan uzağa)
  const ux: [number, number] = [fy, -fx]; // oyuncunun sağı
  const uy: [number, number] = [-fx, -fy]; // sahaya (kameraya) doğru
  return [ux[0], ux[1], -(ux[0] * o.x + ux[1] * o.y), uy[0], uy[1], -(uy[0] * o.x + uy[1] * o.y), 0, 0, 1];
}

/** Verilen eğimde: çember noktasının 3,05 m'de olması kamera yüksekliğini, ayak noktası da yatay uyumu verir. */
function poseAt(pitch: number, inp: CalibInput, depth?: number): { pose: CameraPose; residual: number; rimDepth: number } | null {
  const base = { pitchRad: pitch, rollRad: inp.rollRad ?? 0, ...inp.intrinsics };
  const dr = ray(inp.rimCenter, base);
  const dn = Math.hypot(...dr);
  const dir: V3 = [dr[0] / dn, dr[1] / dn, dr[2] / dn];
  const dg = ray(inp.origin, base);
  if (dg[2] >= -1e-9) return null;
  // Çember noktası = kamera + s·dir, yüksekliği 3,05; ayak noktası aynı dikeyde zeminde.
  // s, ayak ışınının zemin kesişimiyle çemberin yatay konumunu eşleyen en küçük kareler çözümü:
  // zemin(ayak) = (h / -dg.z)·(dg.x, dg.y), h = 3,05 - s·dir.z  →  doğrusal s.
  const kx = dg[0] / -dg[2], ky = dg[1] / -dg[2];
  // s·dir.x = (3,05 - s·dir.z)·kx  ->  s·(dir.x + dir.z·kx) = 3,05·kx  (y için benzer)
  const ax = dir[0] + dir[2] * kx, bx = RIM_HEIGHT_M * kx;
  const ay = dir[1] + dir[2] * ky, by = RIM_HEIGHT_M * ky;
  // Ölçülen çember uzaklığı optik eksen boyunca derinliktir (görünen genişlik = f·çap/derinlik).
  const { z: zAxis } = axes(base.pitchRad, base.rollRad);
  const s = depth !== undefined
    ? depth / (dir[0] * zAxis[0] + dir[1] * zAxis[1] + dir[2] * zAxis[2])
    : (ax * bx + ay * by) / (ax * ax + ay * ay);
  if (!(s > 0)) return null;
  const h = RIM_HEIGHT_M - s * dir[2];
  if (!(h > 0.05)) return null;
  const pose: CameraPose = { ...base, heightM: h };
  const g = groundPoint(inp.origin, pose);
  if (!g) return null;
  const residual = Math.hypot(g.x - s * dir[0], g.y - s * dir[1]);
  return { pose, residual, rimDepth: s * (dir[0] * zAxis[0] + dir[1] * zAxis[1] + dir[2] * zAxis[2]) };
}

/**
 * Kalibrasyonu çözer. Eğim verilmişse (ivmeölçer) doğrudan; verilmemişse çemberin görünen genişliğinden
 * ölçülen uzaklığı en iyi tutturan eğim aranır (−30°…+60°, önce kaba tarama sonra altın oran).
 *
 * Uyarı: genişlikten eğim çok hassastır (1 px genişlik hatası 6,25 m'de ≈ 0,7 m mesafe hatası; sentetik test).
 * Telefonda eğim ivmeölçerden verilmeli; genişlik yalnız tutarlılık kontrolüdür (rimRangeRatio).
 */
export function calibrate(inp: CalibInput): CourtCalibration | null {
  const measured = (RIM_DIAMETER_M * inp.intrinsics.f) / inp.rimWidthPx;
  let sol: ReturnType<typeof poseAt> = null;
  if (inp.pitchRad !== undefined) {
    sol = poseAt(inp.pitchRad, inp);
  } else {
    // Eğim bilinmiyor: çember uzaklığı ölçümle sabitlenir; ayak noktası uyumu (residual) en küçük olan eğim.
    const cost = (p: number) => poseAt(p, inp, measured)?.residual ?? Infinity;
    let best = -Math.PI / 6, bestC = Infinity;
    for (let p = -Math.PI / 6; p <= Math.PI / 3; p += Math.PI / 360) {
      const c = cost(p);
      if (c < bestC) { bestC = c; best = p; }
    }
    let lo = best - Math.PI / 360, hi = best + Math.PI / 360;
    const g = (Math.sqrt(5) - 1) / 2;
    for (let i = 0; i < 40; i++) {
      const a = hi - g * (hi - lo), b = lo + g * (hi - lo);
      if (cost(a) < cost(b)) hi = b; else lo = a;
    }
    sol = poseAt((lo + hi) / 2, inp, measured);
  }
  if (!sol) return null;
  const originWorld = groundPoint(inp.origin, sol.pose);
  if (!originWorld) return null;
  const H = mul3(worldToCourt(originWorld), imageToGroundH(sol.pose));
  return { pose: sol.pose, H, originWorld, residualM: sol.residual, rimRangeRatio: measured / sol.rimDepth };
}

/**
 * Bir pikselin saha mesafesindeki belirsizliği (metre): ±pxErr piksel dikey kaymanın potaya uzaklıkta yarattığı fark.
 * Brief §4.0: hata ≈ (D² + h²)/h · δ.
 */
export function distanceSigmaM(p: Vec2, cal: CourtCalibration, pxErr = 1.5): number {
  const at = (q: Vec2) => {
    const g = groundPoint(q, cal.pose);
    return g ? Math.hypot(g.x - cal.originWorld.x, g.y - cal.originWorld.y) : NaN;
  };
  const a = at({ x: p.x, y: p.y - pxErr }), b = at({ x: p.x, y: p.y + pxErr });
  return Number.isFinite(a) && Number.isFinite(b) ? Math.abs(a - b) / 2 : Infinity;
}

/** Dünya noktasını (X, Y, Z metre) piksele izdüşürür (testler ve görselleştirme için). */
export function project(P: [number, number, number], pose: CameraPose): Vec2 | null {
  const { x, y, z } = axes(pose.pitchRad, pose.rollRad);
  const d: V3 = [P[0], P[1], P[2] - pose.heightM];
  const zc = d[0] * z[0] + d[1] * z[1] + d[2] * z[2];
  if (zc <= 1e-9) return null;
  const xc = d[0] * x[0] + d[1] * x[1] + d[2] * x[2];
  const yc = d[0] * y[0] + d[1] * y[1] + d[2] * y[2];
  return { x: pose.cx + (pose.f * xc) / zc, y: pose.cy + (pose.f * yc) / zc };
}
