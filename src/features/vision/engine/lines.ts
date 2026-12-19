/* eslint-disable @typescript-eslint/array-type -- hoopsight kod stili */
// OTOMATİK KOPYA: hoopsight/engine/src/lines.ts @ 927d7d4. Elle düzenlemeyin; tools/app/sync_engine.sh ile güncelleyin.
// P8 (brief §4.1): üçlük çizgisi görünüyorsa 2/3 kararı çizgiye göre, kalibrasyonsuz (karar 2026-12-15).
//
// Kamera sabit olduğu için yay bir kez aranır: oyuncuların silindiği medyan karede çizgi pikselleri
// (yerel sırt: iki yandaki komşudan belirgin parlak ya da koyu, renksiz; açık zeminde çizgiler siyah olabilir)
// -> bağlı bileşenler -> kavisli büyük bileşenlere elips (Halír–Flusser doğrudan elips oturtma).
// Üçlük yayı: çembere göre çok geniş, düzgün oturan elips; merkezi (çemberin zemindeki izdüşümü) çemberin
// belirgin altında olmalı (ağaç, çit gibi ufuk çizgisindeki sahte yayları eler).
// Karar: ayak noktası elipsin dışında -> 3, içinde -> 2; çizgiye bant kadar yakınsa ya da ayak yayın görülen
// kısmının açısal kapsamı dışındaysa (ör. köşedeki düz bölüm) -> belirsiz (null).

import type { Vec2 } from './types';

type Box = { x1: number; y1: number; x2: number; y2: number };

/** Konik: a x² + b xy + c y² + d x + e y + f = 0 (görüntü pikseli). */
export type Conic = [number, number, number, number, number, number];

export type ThreeArc = {
  conic: Conic;
  /** Elips merkezi (piksel). */
  center: Vec2;
  /** Yayın görülen açısal kapsamı: merkez etrafında 36 dilim (10°), görülenler true. */
  coverage: boolean[];
  /** Görülen yayın yatay genişliği ve oturma hatası (medyan, piksel). */
  spanPx: number;
  fitPx: number;
  /** Yaya oturan piksel sayısı. */
  support: number;
  /** Çizgiler koyu mu (açık zeminde siyah çizgi). Saha yönü aranırken aynı maske kullanılır. */
  dark?: boolean;
  /** Görülen kısmın sehimi (çember genişliği cinsinden; düz parça ≈ 0). */
  bowRim?: number;
};

export type ArcDetectOptions = {
  /** Sırt eşiği: komşulardan en az bu kadar parlak (0–255). */
  ridgeT?: number;
  /** Renksizlik: max(R,G,B) − min(R,G,B) bunun altında. */
  maxSat?: number;
  /** En az bileşen boyu (piksel). */
  minSize?: number;
  /** Yay genişliği ≥ bu × çember genişliği (serbest atış yuvarlağını eler). */
  minSpanRim?: number;
  /** Elipse medyan uzaklık üst sınırı (piksel). */
  maxFitPx?: number;
  /** Çizgi rengi: açık (beyaz), koyu (siyah) ya da ikisi (ayrı ayrı aranır, en iyisi seçilir). */
  polarity?: 'light' | 'dark' | 'both';
  /** Elips merkezi çember merkezinin altında en az bu × çember genişliği (çember 3,05 m'de, çapı 0,46 m: altındaki zemin
   *  noktası düz bakışta kamera yüksekliğinden bağımsız ~6,6 genişlik aşağıda; perspektif elips merkezini biraz yukarı kaydırır). */
  minDropRim?: number;
  /** Elips merkezi çemberden yatayda en çok bu × çember genişliği uzakta (yay çemberin altındaki noktayı çevreler). */
  maxOffRim?: number;
  /** Büyük yarı eksen ≥ bu × çember genişliği (üçlük 6,75 m / 0,46 m ≈ 15; serbest atış yuvarlağı 1,8 m ≈ 4, yakında ≤ ~9). */
  minMajorRim?: number;
  /** Yayın görülen kısmının çizgi pikseliyle kaplı payı (gerçek yay neredeyse kesintisiz; parça birleşimleri değil). */
  minContinuity?: number;
  /** Görülen yayın sehimi ≥ bu × çember genişliği (düz kenarlara oturan dev elipsleri eler). */
  minBowRim?: number;
};

const DEF: Required<ArcDetectOptions> = { ridgeT: 25, maxSat: 60, minSize: 150, minSpanRim: 12, maxFitPx: 1.5, polarity: 'both', minDropRim: 4, maxOffRim: 4, minMajorRim: 10, minContinuity: 0.75, minBowRim: 0.23 };

// ---------- doğrusal cebir (3x3) ----------

function inv3(m: number[]): number[] | null {
  const [a, b, c, d, e, f, g, h, i] = m as [number, number, number, number, number, number, number, number, number];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-18) return null;
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
}

function mm3(A: number[], B: number[]): number[] {
  const C: number[] = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) C[i * 3 + j]! += A[i * 3 + k]! * B[k * 3 + j]!;
  return C;
}

/** 3x3 matrisin gerçel öz değerleri (karakteristik kübik, trigonometrik/Cardano). */
function eig3(M: number[]): number[] {
  const [a, b, c, d, e, f, g, h, i] = M as [number, number, number, number, number, number, number, number, number];
  // λ³ + p2 λ² + p1 λ + p0 = 0
  const p2 = -(a + e + i);
  const p1 = a * e + a * i + e * i - b * d - c * g - f * h;
  const p0 = -(a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g));
  const q = (3 * p1 - p2 * p2) / 9, r = (9 * p2 * p1 - 27 * p0 - 2 * p2 ** 3) / 54;
  const disc = q ** 3 + r * r;
  const shift = -p2 / 3;
  if (disc > 0) {
    const s = Math.cbrt(r + Math.sqrt(disc)), t = Math.cbrt(r - Math.sqrt(disc));
    return [shift + s + t];
  }
  const th = Math.acos(Math.max(-1, Math.min(1, r / Math.sqrt(-(q ** 3) || 1e-300))));
  const m = 2 * Math.sqrt(-q);
  return [shift + m * Math.cos(th / 3), shift + m * Math.cos((th + 2 * Math.PI) / 3), shift + m * Math.cos((th + 4 * Math.PI) / 3)];
}

/** (M − λI) v = 0 çözümü: iki satırın çapraz çarpımı. */
function nullVec(M: number[], l: number): [number, number, number] | null {
  const r = [[M[0]! - l, M[1]!, M[2]!], [M[3]!, M[4]! - l, M[5]!], [M[6]!, M[7]!, M[8]! - l]] as const;
  let best: [number, number, number] | null = null, bn = 0;
  for (const [p, q] of [[0, 1], [0, 2], [1, 2]] as const) {
    const u = r[p], w = r[q];
    const v: [number, number, number] = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const n = Math.hypot(...v);
    if (n > bn) { bn = n; best = v; }
  }
  return best && bn > 0 ? [best[0] / bn, best[1] / bn, best[2] / bn] : null;
}

/** Halír–Flusser doğrudan elips oturtma (sayısal kararlılık için noktalar merkezlenip ölçeklenir). */
export function fitEllipse(xs: number[], ys: number[]): Conic | null {
  const n = xs.length;
  if (n < 6) return null;
  let mx = 0, my = 0;
  for (let k = 0; k < n; k++) { mx += xs[k]!; my += ys[k]!; }
  mx /= n; my /= n;
  let sc = 0;
  for (let k = 0; k < n; k++) sc += Math.hypot(xs[k]! - mx, ys[k]! - my);
  sc = sc / n || 1;
  const S1 = [0, 0, 0, 0, 0, 0, 0, 0, 0], S2 = [0, 0, 0, 0, 0, 0, 0, 0, 0], S3 = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let k = 0; k < n; k++) {
    const x = (xs[k]! - mx) / sc, y = (ys[k]! - my) / sc;
    const d1 = [x * x, x * y, y * y], d2 = [x, y, 1];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      S1[i * 3 + j]! += d1[i]! * d1[j]!;
      S2[i * 3 + j]! += d1[i]! * d2[j]!;
      S3[i * 3 + j]! += d2[i]! * d2[j]!;
    }
  }
  const S3i = inv3(S3);
  if (!S3i) return null;
  const S2t = [S2[0]!, S2[3]!, S2[6]!, S2[1]!, S2[4]!, S2[7]!, S2[2]!, S2[5]!, S2[8]!];
  const T = mm3(S3i, S2t).map((v) => -v); // a2 = T a1
  const Mr = mm3(S2, T).map((v, k) => S1[k]! + v);
  // C1⁻¹ = [[0,0,1/2],[0,-1,0],[1/2,0,0]]
  const M = [Mr[6]! / 2, Mr[7]! / 2, Mr[8]! / 2, -Mr[3]!, -Mr[4]!, -Mr[5]!, Mr[0]! / 2, Mr[1]! / 2, Mr[2]! / 2];
  let a1: [number, number, number] | null = null;
  for (const l of eig3(M)) {
    const v = nullVec(M, l);
    if (v && 4 * v[0] * v[2] - v[1] * v[1] > 0) { a1 = v; break; }
  }
  if (!a1) return null;
  const a2 = [T[0]! * a1[0] + T[1]! * a1[1] + T[2]! * a1[2], T[3]! * a1[0] + T[4]! * a1[1] + T[5]! * a1[2], T[6]! * a1[0] + T[7]! * a1[1] + T[8]! * a1[2]];
  // Ölçekli koordinatlardan (u=(x−mx)/sc) görüntü koordinatına geri: konik katsayıları açılır.
  const [A, B, C] = a1, [D, E, F] = a2 as [number, number, number];
  const s2 = sc * sc;
  const a = A / s2, b = B / s2, c = C / s2;
  const d = -2 * a * mx - b * my + D / sc;
  const e = -2 * c * my - b * mx + E / sc;
  const f = a * mx * mx + b * mx * my + c * my * my - (D * mx + E * my) / sc + F;
  const nrm = Math.hypot(a, b, c, d, e, f) || 1;
  return [a / nrm, b / nrm, c / nrm, d / nrm, e / nrm, f / nrm];
}

export function conicValue(q: Conic, p: Vec2): number {
  return q[0] * p.x * p.x + q[1] * p.x * p.y + q[2] * p.y * p.y + q[3] * p.x + q[4] * p.y + q[5];
}

/** Noktanın koniğe yaklaşık geometrik uzaklığı (piksel): |F| / |∇F|. */
export function conicDistance(q: Conic, p: Vec2): number {
  const gx = 2 * q[0] * p.x + q[1] * p.y + q[3], gy = q[1] * p.x + 2 * q[2] * p.y + q[4];
  return Math.abs(conicValue(q, p)) / (Math.hypot(gx, gy) || 1e-12);
}

export function conicCenter(q: Conic): Vec2 | null {
  const det = 4 * q[0] * q[2] - q[1] * q[1];
  if (Math.abs(det) < 1e-18) return null;
  return { x: (q[1] * q[4] - 2 * q[2] * q[3]) / det, y: (q[1] * q[3] - 2 * q[0] * q[4]) / det };
}

/** Elipsin yarı eksenleri (piksel); elips değilse null. */
export function ellipseAxes(q: Conic): { major: number; minor: number } | null {
  const c = conicCenter(q);
  if (!c) return null;
  const F = conicValue(q, c);
  const tr = q[0] + q[2], det = q[0] * q[2] - (q[1] * q[1]) / 4;
  if (det <= 0) return null;
  const d = Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
  const l1 = tr / 2 + d, l2 = tr / 2 - d;
  if (-F / l1 <= 0 || -F / l2 <= 0) return null;
  const a1 = Math.sqrt(-F / l1), a2 = Math.sqrt(-F / l2);
  return { major: Math.max(a1, a2), minor: Math.min(a1, a2) };
}

/** Koniği ölçekler: (x, y) koordinatları s ile çarpılmış görüntüye taşır (ör. 640 -> 1920: s = 3). */
export function scaleConic(q: Conic, s: number): Conic {
  return [q[0] / (s * s), q[1] / (s * s), q[2] / (s * s), q[3] / s, q[4] / s, q[5]];
}

// ---------- çizgi pikselleri ----------

/** RGB (w*h*3) -> beyaz çizgi maskesi. Yalnız çemberin altındaki satırlar (zemin) taranır. */
export function lineMask(rgb: Uint8Array, w: number, h: number, yFrom: number, opts: ArcDetectOptions = {}, dark = false): Uint8Array {
  const o = { ...DEF, ...opts };
  const sg = dark ? -1 : 1;
  const k = Math.max(2, Math.round(w / 160));
  const L = new Float32Array(w * h);
  for (let i = 0, p = 0; i < w * h; i++, p += 3) L[i] = (rgb[p]! + rgb[p + 1]! + rgb[p + 2]!) / 3;
  const m = new Uint8Array(w * h);
  const dirs: Array<[number, number]> = [[k, 0], [0, k], [k, k], [k, -k]];
  for (let y = Math.max(k, Math.floor(yFrom)); y < h - k; y++) {
    for (let x = k; x < w - k; x++) {
      const i = y * w + x, p = i * 3;
      const sat = Math.max(rgb[p]!, rgb[p + 1]!, rgb[p + 2]!) - Math.min(rgb[p]!, rgb[p + 1]!, rgb[p + 2]!);
      if (sat >= o.maxSat) continue;
      const v = L[i]!;
      for (const [dx, dy] of dirs) {
        if (sg * (v - L[i + dy * w + dx]!) > o.ridgeT && sg * (v - L[i - dy * w - dx]!) > o.ridgeT) { m[i] = 1; break; }
      }
    }
  }
  return m;
}

/** 8-komşulu bağlı bileşenler: her bileşenin piksel koordinatları. */
function components(m: Uint8Array, w: number, h: number, minSize: number): Array<{ xs: number[]; ys: number[] }> {
  const seen = new Uint8Array(w * h);
  const out: Array<{ xs: number[]; ys: number[] }> = [];
  const stack: number[] = [];
  for (let s = 0; s < w * h; s++) {
    if (!m[s] || seen[s]) continue;
    const xs: number[] = [], ys: number[] = [];
    stack.push(s); seen[s] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % w, y = (i - x) / w;
      xs.push(x); ys.push(y);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (m[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
      }
    }
    if (xs.length >= minSize) out.push({ xs, ys });
  }
  return out;
}

function median(a: number[]): number {
  const s = [...a].sort((p, q) => p - q);
  return s.length ? s[Math.floor(s.length / 2)]! : Infinity;
}

/** Bileşenin "kalınlığı": PCA küçük öz değerinin karekökü. Düz çizgi ≈ 1, kavisli yay büyük. */
function thickness(xs: number[], ys: number[]): number {
  const n = xs.length;
  let mx = 0, my = 0;
  for (let k = 0; k < n; k++) { mx += xs[k]!; my += ys[k]!; }
  mx /= n; my /= n;
  let sxx = 0, syy = 0, sxy = 0;
  for (let k = 0; k < n; k++) { const dx = xs[k]! - mx, dy = ys[k]! - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
  sxx /= n; syy /= n; sxy /= n;
  const tr = sxx + syy, det = sxx * syy - sxy * sxy;
  return Math.sqrt(Math.max(0, tr / 2 - Math.sqrt(Math.max(0, (tr * tr) / 4 - det))));
}

/**
 * Elipsin desteği: merkez etrafında 36 açı diliminde (10°) tutulan pikseller; puan = en büyük kesintisiz kavisteki
 * piksel sayısı (≤ 2 boş dilim boşluk, ≤ 22 dilim = 220°). Üçlük yayı potanın bir yanında tek kavistir; dip çizgiyle
 * yayı ya da iki ayrı çizgiyi birleştiren elipsler böylece düşük puan alır.
 */
/**
 * Yayın görülen kısmının sehimi (piksel): pikseller ana eksenlerine döndürülüp y = a·u² + b·u + c oturtulur,
 * sehim = |a|·(L/2)² (L: görülen uzunluk). Düz parça ≈ 0; çizgi kalınlığı ve gürültüden etkilenmez.
 */
function bow(q: Conic, c: Vec2, cov: boolean[], xs: number[], ys: number[]): number {
  const px: number[] = [], py: number[] = [];
  for (let k = 0; k < xs.length; k++) {
    const p = { x: xs[k]!, y: ys[k]! };
    if (conicDistance(q, p) > 2) continue;
    const b = Math.floor(((Math.atan2(p.y - c.y, p.x - c.x) + Math.PI) / (2 * Math.PI)) * 36) % 36;
    if (cov[b]) { px.push(p.x); py.push(p.y); }
  }
  const n = px.length;
  if (n < 6) return 0;
  let mx = 0, my = 0;
  for (let k = 0; k < n; k++) { mx += px[k]!; my += py[k]!; }
  mx /= n; my /= n;
  let sxx = 0, sxy = 0, syy = 0;
  for (let k = 0; k < n; k++) { const dx = px[k]! - mx, dy = py[k]! - my; sxx += dx * dx; sxy += dx * dy; syy += dy * dy; }
  const th = 0.5 * Math.atan2(2 * sxy, sxx - syy), ct = Math.cos(th), st = Math.sin(th);
  // u: çizgi boyunca, v: dik; v = a u² + b u + c en küçük kareler (normal denklemler)
  let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, t0 = 0, t1 = 0, t2 = 0, lo = Infinity, hi = -Infinity;
  for (let k = 0; k < n; k++) {
    const dx = px[k]! - mx, dy = py[k]! - my, u = dx * ct + dy * st, v = -dx * st + dy * ct, u2 = u * u;
    s0++; s1 += u; s2 += u2; s3 += u2 * u; s4 += u2 * u2; t0 += v; t1 += u * v; t2 += u2 * v;
    if (u < lo) lo = u;
    if (u > hi) hi = u;
  }
  const sol = solve3([s4, s3, s2, s3, s2, s1, s2, s1, s0], [t2, t1, t0]);
  if (!sol) return 0;
  const half = (hi - lo) / 2;
  return Math.abs(sol[0]) * half * half;
}

function solve3(m: number[], r: number[]): [number, number, number] | null {
  const det = (a: number[]) => a[0]! * (a[4]! * a[8]! - a[5]! * a[7]!) - a[1]! * (a[3]! * a[8]! - a[5]! * a[6]!) + a[2]! * (a[3]! * a[7]! - a[4]! * a[6]!);
  const d = det(m);
  if (Math.abs(d) < 1e-12) return null;
  const col = (i: number) => m.map((v, k) => (k % 3 === i ? r[(k / 3) | 0]! : v));
  return [det(col(0)) / d, det(col(1)) / d, det(col(2)) / d];
}

function arcScore(q: Conic, xs: number[], ys: number[], step: number, tol: number): { score: number; lo: number; hi: number; bins: boolean[] } {
  const c = conicCenter(q);
  const none = { score: 0, lo: 0, hi: 0, bins: new Array<boolean>(36).fill(false) };
  if (!c) return none;
  const cnt = new Array<number>(36).fill(0), lo = new Array<number>(36).fill(Infinity), hi = new Array<number>(36).fill(-Infinity);
  for (let i = 0; i < xs.length; i += step) {
    const p = { x: xs[i]!, y: ys[i]! };
    if (conicDistance(q, p) > tol) continue;
    const b = Math.floor(((Math.atan2(p.y - c.y, p.x - c.x) + Math.PI) / (2 * Math.PI)) * 36) % 36;
    cnt[b]!++;
    if (p.x < lo[b]!) lo[b] = p.x;
    if (p.x > hi[b]!) hi[b] = p.x;
  }
  let best = none;
  for (let s0 = 0; s0 < 36; s0++) {
    if (!cnt[s0] || cnt[(s0 + 35) % 36]) continue; // kavis başı: önceki dilim boş
    let sum = 0, gap = 0, l = Infinity, h = -Infinity;
    const bins = new Array<boolean>(36).fill(false);
    for (let k = 0; k < 22; k++) {
      const b = (s0 + k) % 36;
      if (cnt[b]! >= 3) { sum += cnt[b]!; gap = 0; bins[b] = true; l = Math.min(l, lo[b]!); h = Math.max(h, hi[b]!); } else if (++gap > 2) break;
    }
    if (sum > best.score) best = { score: sum, lo: l, hi: h, bins };
  }
  return best; // her dilim doluysa (tam elips) kavis başı yok -> puan 0
}

/** RANSAC: 6'lı rastgele örneklerden elips; puan = tek kesintisiz kavisteki piksel sayısı, kavis genişliği ≥ minSpan. */
function ransacEllipse(xs: number[], ys: number[], minSpan: number, maxDim: number, iters = 400): Conic[] {
  const n = xs.length;
  let seed = 12345;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
  const step = Math.max(1, Math.floor(n / 1500)); // hız için değerlendirme alt örneklemi
  const top: Array<{ q: Conic; score: number; c: Vec2 }> = [];
  for (let it = 0; it < iters; it++) {
    const sx: number[] = [], sy: number[] = [];
    for (let k = 0; k < 6; k++) { const i = rnd(); sx.push(xs[i]!); sy.push(ys[i]!); }
    if (Math.max(...sx) - Math.min(...sx) < minSpan / 3) continue;
    const q = fitEllipse(sx, sy);
    if (!q) continue;
    // Düz çizgiye (dip çizgi) oturan çok yassı ya da dev elipsler yay değildir
    const ax = ellipseAxes(q);
    if (!ax || ax.minor < 0.1 * ax.major || ax.major > 4 * maxDim) continue;
    const a = arcScore(q, xs, ys, step, 1.5);
    if (a.hi - a.lo < minSpan || !a.score) continue;
    // En iyi 12 farklı aday (merkezleri 10 px'ten uzak)
    const c = conicCenter(q)!;
    const same = top.findIndex((t) => Math.hypot(t.c.x - c.x, t.c.y - c.y) < 10);
    if (same >= 0) { if (a.score > top[same]!.score) top[same] = { q, score: a.score, c }; }
    else top.push({ q, score: a.score, c });
    top.sort((p, r) => r.score - p.score);
    if (top.length > 12) top.pop();
  }
  return top.map((t) => t.q);
}

/**
 * Süreklilik: elipsin desteklenen kavisi boyunca (0,5° adım) örnek noktaların kaçında çizgi pikseli var (3x3).
 * Boyalı yay ≈ 1; iki ayrı yapıyı birleştiren elips düşük.
 */
function continuity(q: Conic, c: Vec2, cov: boolean[], pool: Uint8Array, w: number, h: number): number {
  let hit = 0, n = 0;
  for (let k = 0; k < 720; k++) {
    const t = -Math.PI + (2 * Math.PI * (k + 0.5)) / 720;
    if (!cov[Math.floor(((t + Math.PI) / (2 * Math.PI)) * 36) % 36]) continue;
    const dx = Math.cos(t), dy = Math.sin(t);
    const A = q[0] * dx * dx + q[1] * dx * dy + q[2] * dy * dy;
    const B = 2 * q[0] * c.x * dx + q[1] * (c.x * dy + c.y * dx) + 2 * q[2] * c.y * dy + q[3] * dx + q[4] * dy;
    const D = B * B - 4 * A * conicValue(q, c);
    if (D < 0 || A === 0) continue;
    const r = (-B + Math.sqrt(D)) / (2 * A);
    const x = Math.round(c.x + r * dx), y = Math.round(c.y + r * dy);
    if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) continue;
    n++;
    let f = false;
    for (let yy = -1; yy <= 1 && !f; yy++) for (let xx = -1; xx <= 1; xx++) if (pool[(y + yy) * w + x + xx]) { f = true; break; }
    if (f) hit++;
  }
  return n ? hit / n : 0;
}

/**
 * Üçlük yayını arar. `rgb` genellikle küçültülmüş medyan kare (ör. 640x360); `rim` aynı ölçekte.
 * Bulamazsa (çizgi yok/silik/kısa) null: o zaman 2/3 için pota altı kalibrasyonu gerekir.
 */
export function detectThreeArc(rgb: Uint8Array, w: number, h: number, rim: Box, opts: ArcDetectOptions = {}): ThreeArc | null {
  const o = { ...DEF, ...opts };
  let best: (ThreeArc & { score: number }) | null = null;
  for (const dark of o.polarity === 'both' ? [false, true] : [o.polarity === 'dark']) {
    const a = detectInMask(lineMask(rgb, w, h, rim.y2, o, dark), w, h, rim, o);
    if (a && (!best || a.score > best.score)) best = { ...a, dark };
  }
  if (!best) return null;
  return { conic: best.conic, center: best.center, coverage: best.coverage, spanPx: best.spanPx, fitPx: best.fitPx, support: best.support, dark: !!best.dark, bowRim: best.bowRim };
}

function detectInMask(mask: Uint8Array, w: number, h: number, rim: Box, o: Required<ArcDetectOptions>): (ThreeArc & { score: number }) | null {
  const rimW = rim.x2 - rim.x1;
  const minSpan = o.minSpanRim * rimW;
  // Havuz: kavisli parçalar (düz çizgiler, ör. boyalı alan ve dip çizgi, elenir). Yay oyuncu ya da çizgi kesişimiyle
  // birkaç parçaya bölünmüş olabilir; elips bütün havuzda aranır ki parçalar birlikte desteklesin.
  const xs: number[] = [], ys: number[] = [];
  for (const cp of components(mask, w, h, Math.round(o.minSize / 3))) {
    if (thickness(cp.xs, cp.ys) < 1.5) continue;
    for (let k = 0; k < cp.xs.length; k++) { xs.push(cp.xs[k]!); ys.push(cp.ys[k]!); }
  }
  if (xs.length < o.minSize) return null;
  const pool = new Uint8Array(w * h);
  for (let k = 0; k < xs.length; k++) pool[ys[k]! * w + xs[k]!] = 1;
  let best: (ThreeArc & { score: number }) | null = null;
  for (let q of ransacEllipse(xs, ys, minSpan, Math.max(w, h), 1500)) {
    // Yalnız elipse yakın piksellerle yeniden oturt (iki tur)
    for (let it = 0; it < 2; it++) {
      const ix: number[] = [], iy: number[] = [];
      for (let k = 0; k < xs.length; k++) if (conicDistance(q, { x: xs[k]!, y: ys[k]! }) <= 2) { ix.push(xs[k]!); iy.push(ys[k]!); }
      const q2 = ix.length >= 6 ? fitEllipse(ix, iy) : null;
      if (!q2) break;
      q = q2;
    }
    const c = conicCenter(q);
    const ax = ellipseAxes(q);
    if (!c || !ax || ax.minor < 0.1 * ax.major) continue;
    const run = arcScore(q, xs, ys, 1, 2);
    const inl: number[] = [];
    for (let k = 0; k < xs.length; k++) { const d = conicDistance(q, { x: xs[k]!, y: ys[k]! }); if (d <= 2) inl.push(d); }
    const fit = median(inl);
    const arcSpan = run.hi - run.lo;
    // Görülen yay = yalnız ana kesintisiz kavis (elipsin başka çizgilere değdiği yerler sayılmaz)
    const cov = run.bins, support = run.score;
    if (fit > o.maxFitPx || arcSpan < minSpan || support < o.minSize) continue;
    // Çember yayın çevrelediği bölgede olmalı
    if (Math.abs((rim.x1 + rim.x2) / 2 - c.x) > arcSpan) continue;
    // Çembere göre yer: merkez çemberin altındaki zemin noktası civarında, yay üçlük ölçüsünde
    const rcx = (rim.x1 + rim.x2) / 2, rcy = (rim.y1 + rim.y2) / 2;
    if (c.y - rcy < o.minDropRim * rimW || Math.abs(c.x - rcx) > o.maxOffRim * rimW || ax.major < o.minMajorRim * rimW) continue;
    // Üçlük yayı potanın saha tarafında: görülen kısım elipsin alt (kameraya yakın) yarısında. Ufuktaki çizgiler,
    // çatı ve çit kenarları elipsin üst yarısına düşer.
    let upper = 0;
    for (let b = 0; b < 36; b++) if (cov[b] && Math.sin(-Math.PI + ((b + 0.5) * Math.PI) / 18) < -0.17) upper++;
    if (upper > 1) continue;
    const cont = continuity(q, c, cov, pool, w, h);
    if (cont < o.minContinuity) continue;
    // Kavis: görülen kısım düz bir çizgiyle de açıklanıyorsa (ufuk, çit dibi, boyalı alan kenarı) yay değildir.
    const bowRim = bow(q, c, cov, xs, ys) / rimW;
    if (bowRim < o.minBowRim) continue;
    const score = run.score * cont * cont;
    if (!best || score > best.score) best = { conic: q, center: c, coverage: cov, spanPx: arcSpan, fitPx: fit, support, bowRim, score };
  }
  return best;
}

export type LinePointsDecision = { points: 2 | 3 | null; distancePx: number; reason?: 'band' | 'outside_coverage' };

/** Ayak noktaları (görüntü pikseli, yayla aynı ölçek) -> 2/3. Bant: çizgiye bundan yakınsa belirsiz. */
export function decidePointsByLine(feetPx: Vec2[], arc: ThreeArc, bandPx: number): LinePointsDecision | null {
  if (!feetPx.length) return null;
  const insideSign = Math.sign(conicValue(arc.conic, arc.center)) || 1;
  // Yayın içine en çok giren (2'ye en yakın) ayak belirleyici: brief §4.1 "ayağın hiçbir kısmı çizginin içinde olmamalı"
  let worst: { inside: boolean; d: number; p: Vec2 } | null = null;
  for (const p of feetPx) {
    const inside = Math.sign(conicValue(arc.conic, p)) === insideSign;
    const d = conicDistance(arc.conic, p);
    const sd = inside ? -d : d;
    if (!worst || sd < (worst.inside ? -worst.d : worst.d)) worst = { inside, d, p };
  }
  const w = worst!;
  const a = Math.atan2(w.p.y - arc.center.y, w.p.x - arc.center.x);
  const bin = Math.floor(((a + Math.PI) / (2 * Math.PI)) * 36) % 36;
  const covered = arc.coverage[bin] || arc.coverage[(bin + 1) % 36] || arc.coverage[(bin + 35) % 36];
  if (!covered) return { points: null, distancePx: w.d, reason: 'outside_coverage' };
  if (w.d <= bandPx) return { points: null, distancePx: w.d, reason: 'band' };
  return { points: w.inside ? 2 : 3, distancePx: w.d };
}

/** Yayın görülen kısmından ekranda çizim için noktalar (merkezden ışın–konik kesişimi, n açı). */
export function sampleArc(arc: ThreeArc, n = 120): Vec2[] {
  const q = arc.conic, { x: x0, y: y0 } = arc.center;
  const out: Vec2[] = [];
  for (let k = 0; k < n; k++) {
    const t = -Math.PI + (2 * Math.PI * (k + 0.5)) / n;
    if (!arc.coverage[Math.floor(((t + Math.PI) / (2 * Math.PI)) * 36) % 36]) continue;
    const dx = Math.cos(t), dy = Math.sin(t);
    const A = q[0] * dx * dx + q[1] * dx * dy + q[2] * dy * dy;
    const B = 2 * q[0] * x0 * dx + q[1] * (x0 * dy + y0 * dx) + 2 * q[2] * y0 * dy + q[3] * dx + q[4] * dy;
    const C = conicValue(q, arc.center);
    const D = B * B - 4 * A * C;
    if (D < 0 || A === 0) continue;
    const r = (-B + Math.sqrt(D)) / (2 * A);
    out.push({ x: x0 + r * dx, y: y0 + r * dy });
  }
  return out;
}
