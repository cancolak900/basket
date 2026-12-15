// OTOMATİK KOPYA: hoopsight/engine/src/calibration.ts @ 1a1d279. Elle düzenlemeyin; tools/app/sync_engine.sh ile güncelleyin.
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

import type { Conic } from './lines';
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
  /** Kaynak: pota altı adımı ya da üçlük yayı (calibrateFromArc). */
  source?: 'under_rim' | 'arc';
  /** Yay kaynağında: yayın zemindeki yarıçapı (metre; FIBA 6,75, NBA 7,24, sokakta daha kısa olabilir). */
  arcRadiusM?: number;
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

// ---------- üçlük yayından kalibrasyon (pota altı adımı olmadan) ----------
//
// Yay zemindeki bir çemberin görüntüsüdür; çemberin merkezi çemberin (potanın) tam altındadır.
// Doğru eğimde görüntü -> zemin dönüşümü yayı yeniden çembere çevirir: eğim verilmemişse (ivmeölçer yoksa)
// çembere en çok benzeten eğim aranır. Çemberin merkezi pota altı noktasını (origin) verir; ölçek ve kamera
// yüksekliği pota altı adımındaki gibi çemberden (3,05 m) gelir. residualM: çember yayın merkezinin üstünde mi.

function inv3(m: number[]): number[] | null {
  const [a, b, c, d, e, f, g, h, i] = m as [number, number, number, number, number, number, number, number, number];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-18) return null;
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det,
    C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
}

/** Konik (görüntü) -> zemindeki konik, eğim verilince; h = 1 (ölçek sonra). */
function groundConic(q: Conic, pose: CameraPose): number[] | null {
  const Hi = inv3(imageToGroundH(pose)); // zemin -> görüntü
  if (!Hi) return null;
  const C = [q[0], q[1] / 2, q[3] / 2, q[1] / 2, q[2], q[4] / 2, q[3] / 2, q[4] / 2, q[5]];
  const T = [Hi[0]!, Hi[3]!, Hi[6]!, Hi[1]!, Hi[4]!, Hi[7]!, Hi[2]!, Hi[5]!, Hi[8]!];
  return mul3(mul3(T, C), Hi);
}

/** Zemindeki koniğin çembere uzaklığı (0 = tam çember) ve çemberin merkezi, yarıçapı. */
function circleOf(M: number[]): { err: number; c: Vec2; r: number } | null {
  const A = M[0]!, B = 2 * M[1]!, C = M[4]!, D = 2 * M[2]!, E = 2 * M[5]!, F = M[8]!;
  const err = Math.hypot(A - C, B) / (Math.abs(A) + Math.abs(C));
  const det = 4 * A * C - B * B;
  if (Math.abs(det) < 1e-18 || A * C <= 0) return null;
  const x = (B * E - 2 * C * D) / det, y = (B * D - 2 * A * E) / det;
  const g = A * x * x + B * x * y + C * y * y + D * x + E * y + F;
  const r2 = -g / ((A + C) / 2);
  return r2 > 0 ? { err, c: { x, y }, r: Math.sqrt(r2) } : null;
}

export type ArcCalibInput = Omit<CalibInput, 'origin'> & { conic: Conic; /** Çembersellik üst sınırı (varsayılan 0,08). */ maxCircularity?: number };

/**
 * Üçlük yayından saha kalibrasyonu. Eğim verilmişse (ivmeölçer) o kullanılır, yoksa −15°…+60° arasında yayı
 * zeminde çembere en çok benzeten eğim aranır. Yay çembere oturmuyorsa (circularity > 0,08) null.
 */
export function calibrateFromArc(inp: ArcCalibInput): (CourtCalibration & { circularity: number }) | null {
  const base = (pitch: number): CameraPose => ({ pitchRad: pitch, rollRad: inp.rollRad ?? 0, heightM: 1, ...inp.intrinsics });
  const at = (pitch: number) => { const M = groundConic(inp.conic, base(pitch)); return M ? circleOf(M) : null; };
  const cost = (pitch: number) => {
    const c = at(pitch);
    return c && c.c.y > 0 ? c.err : Infinity; // çemberin merkezi kameranın önünde
  };
  let pitch = inp.pitchRad;
  if (pitch === undefined) {
    const step = Math.PI / 360;
    let best = -Math.PI / 12, bestC = Infinity;
    for (let p = -Math.PI / 12; p <= Math.PI / 3; p += step) { const c = cost(p); if (c < bestC) { bestC = c; best = p; } }
    let lo = best - step, hi = best + step;
    const g = (Math.sqrt(5) - 1) / 2;
    for (let i = 0; i < 40; i++) {
      const a = hi - g * (hi - lo), b = lo + g * (hi - lo);
      if (cost(a) < cost(b)) hi = b; else lo = a;
    }
    pitch = (lo + hi) / 2;
  }
  const circ = at(pitch);
  if (!circ || circ.c.y <= 0 || circ.err > (inp.maxCircularity ?? 0.08)) return null;
  const origin = project([circ.c.x, circ.c.y, 0], base(pitch));
  if (!origin) return null;
  const cal = calibrate({
    intrinsics: inp.intrinsics, rimCenter: inp.rimCenter, rimWidthPx: inp.rimWidthPx, origin, pitchRad: pitch,
    ...(inp.rollRad !== undefined ? { rollRad: inp.rollRad } : {}),
  });
  if (!cal) return null;
  return { ...cal, source: 'arc', arcRadiusM: circ.r * cal.pose.heightM, circularity: circ.err };
}

/**
 * Odak uzaklığı ve eğim bilinmiyorsa (canlı test sitesi, ivmeölçersiz video): 35 mm eşdeğeri 13–80 mm ve
 * yatırma ±6° taranır; yayı en iyi çembere çeviren ve çemberi yay merkezinin üstüne oturtan çözüm seçilir.
 * Kötü koşullu bir aramadır (odak, eğim ve yükseklik birbirinin yerine geçebilir): yalnız tahmin, telefonda
 * ivmeölçer ve kamera odağıyla calibrateFromArc kullanılır. Makul değilse (h 0,6–4 m, yay 5,5–7,6 m) null.
 */
export function searchArcCalibration(inp: { conic: Conic; rimCenter: Vec2; rimWidthPx: number; width: number; height: number }):
  (CourtCalibration & { circularity: number; focal35: number }) | null {
  let best: (CourtCalibration & { circularity: number; focal35: number }) | null = null, bestJ = Infinity;
  for (let f35 = 13; f35 <= 80; f35 += 1) {
    const f = ((Math.max(inp.width, inp.height) * 5) / 4) * f35 / 43.27;
    for (let rd = -6; rd <= 6; rd += 0.5) {
      const c = calibrateFromArc({
        conic: inp.conic, rimCenter: inp.rimCenter, rimWidthPx: inp.rimWidthPx, maxCircularity: 0.05,
        intrinsics: { f, cx: inp.width / 2, cy: inp.height / 2 }, rollRad: (rd * Math.PI) / 180,
      });
      if (!c || c.pose.heightM < 0.6 || c.pose.heightM > 4 || c.arcRadiusM! < 5.5 || c.arcRadiusM! > 7.6) continue;
      const J = c.circularity + c.residualM / c.arcRadiusM!;
      if (J < bestJ) { bestJ = J; best = { ...c, focal35: f35 }; }
    }
  }
  return best && best.residualM < 0.4 ? best : null;
}
