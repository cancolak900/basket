// OTOMATİK KOPYA: hoopsight/engine/src/release.ts @ 0dcc603. Elle düzenlemeyin; tools/app/sync_engine.sh ile güncelleyin.
// Bırakma açısı, hızı, yüksekliği ve bırakma süresi (Ball AI'daki gibi). Kamera şutörün arkasında: görüntüde top
// neredeyse dikey gider, görüntüdeki açı anlamsız. Bu yüzden fizikle:
//   T  = bırakıştan topun çember yüksekliğine inişine kadar süre (görüntüde top çember hizasına indiği an; o anda
//        top çemberin derinliğinde olduğu için doğru)
//   h  = bırakış yüksekliği: ayak ile top arasındaki piksel farkı × (top çapı / top genişliği) (şutörün derinliğinde ölçek)
//   D  = bırakış noktasının çembere yatay uzaklığı: saha kalibrasyonundan (ayak mesafesi) ya da çember ve top
//        boyutundan (Z = f·çap/genişlik; f telefonda biliniyor, videoda tahmin)
//   dikey hız vy = (3,05 − h + g·T²/2) / T, yatay hız vx = D / T, açı = atan(vy / vx)
// Bırakma süresi: topun bırakıştan önceki son en alçak noktası (toplama / dip) ile bırakış arası.

import type { TrailPoint } from './balltrack';
import type { Box } from './roi';
import type { Vec2 } from './types';

export type ReleaseConfig = {
  g: number;
  rimHeightM: number;
  ballDiamM: number;
  /** Çember (+ file) kutusunun genişliğine karşılık gelen gerçek çap. */
  rimDiamM: number;
  /** Ayak bileği noktası yerden bu kadar yukarıda. */
  ankleHeightM: number;
  /** Bırakma süresi için geriye bakılan en uzun süre. */
  gatherMaxMs: number;
  /** Geriye yürürken top en alçak noktadan bu kadar top genişliği yukarı çıkınca dip bulundu sayılır. */
  gatherTolBall: number;
  /** Bırakış yüksekliği bu aralıkta değilse açı verilmez (ölçüm tutarsız). */
  minReleaseHeightM: number;
  maxReleaseHeightM: number;
  /** Fizik tepe / görüntü tepe oranı bu aralıkta değilse açı ve hız verilmez (bırakış anı ya da kamera açısı yanlış;
   *  derinlik düzeltmeli; warmup/dondon: iyi ölçümler 0,93–1,08, yan açılı bölüm 0,76–0,82, sekme 1,2–1,75). */
  minApexRatio: number;
  maxApexRatio: number;
  /** Serbest atış modunda (kalibrasyon yoksa) bırakış noktasının çembere uzaklığı: çizgi 4,225 m + çizginin gerisi. */
  freeThrowDistM: number;
  /** Odak bilinmiyorsa 35 mm eşdeğeri (telefon ana kamerası ~26 mm). */
  defaultFocal35: number;
};

export const DEFAULT_RELEASE: ReleaseConfig = {
  g: 9.81,
  rimHeightM: 3.05,
  ballDiamM: 0.24,
  rimDiamM: 0.46,
  ankleHeightM: 0.08,
  gatherMaxMs: 2000,
  gatherTolBall: 0.5,
  minReleaseHeightM: 1.5,
  maxReleaseHeightM: 3.6,
  minApexRatio: 0.85,
  maxApexRatio: 1.15,
  freeThrowDistM: 4.35,
  defaultFocal35: 26,
};

export type ReleaseMetrics = {
  /** Toplama/dip anından bırakışa (ms). */
  releaseMs?: number;
  /** Bırakıştan topun çember yüksekliğine inişine (ms). */
  flightMs?: number;
  angleDeg?: number;
  speedMps?: number;
  releaseHeightM?: number;
  distanceM?: number;
  /** D nereden: saha kalibrasyonu, ya da çember/top boyutu + odak (odak 'assumed' ise tahmini). */
  distanceSource?: 'court' | 'free_throw_line' | 'size_focal' | 'size_assumed_focal';
  /** Tepe yüksekliği: fizikten (h + vy²/2g) ve görüntüden (halkanın üstü, çember ölçeğinde); tutarlılık testi. */
  apexM?: number;
  apexImgM?: number;
};

/** y = a t² + b t + c en küçük kareler (t ms, ölçek için t0'a göre saniye). */
function fitQuad(pts: { t: number; y: number }[], t0: number): [number, number, number] | undefined {
  if (pts.length < 4) return undefined;
  let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, y0 = 0, y1 = 0, y2 = 0;
  for (const p of pts) {
    const t = (p.t - t0) / 1000, t2 = t * t;
    s0++; s1 += t; s2 += t2; s3 += t2 * t; s4 += t2 * t2; y0 += p.y; y1 += p.y * t; y2 += p.y * t2;
  }
  // [s4 s3 s2; s3 s2 s1; s2 s1 s0] [a b c] = [y2 y1 y0]
  const det = (m: number[]) => m[0]! * (m[4]! * m[8]! - m[5]! * m[7]!) - m[1]! * (m[3]! * m[8]! - m[5]! * m[6]!) + m[2]! * (m[3]! * m[7]! - m[4]! * m[6]!);
  const M = [s4, s3, s2, s3, s2, s1, s2, s1, s0];
  const D = det(M);
  if (Math.abs(D) < 1e-12) return undefined;
  const col = (i: number, v: number[]) => M.map((x, k) => (k % 3 === i ? v[Math.floor(k / 3)]! : x));
  const v = [y2, y1, y0];
  return [det(col(0, v)) / D, det(col(1, v)) / D, det(col(2, v)) / D];
}

/**
 * Bırakıştan geriye: dizi (top ya da bilek yüksekliği, görüntü y) aşağı inmeye devam ettikçe en alçak nokta; `tol`
 * piksel yukarı çıkınca (önceki tutuş/sektirme) dur ve en alçak noktayı döndür.
 */
export function findGather(series: { t: number; y: number }[], tRel: number, tol: number, maxMs: number): number | undefined {
  const pre = series.filter((p) => p.t <= tRel && p.t >= tRel - maxMs).sort((a, b) => b.t - a.t);
  if (pre.length < 3) return undefined;
  let best = pre[0]!;
  let lastT = best.t;
  for (const p of pre) {
    if (lastT - p.t > 400) return undefined; // boşluk: dip görülmedi
    lastT = p.t;
    if (p.y > best.y) best = p;
    else if (p.y < best.y - tol) return best.t;
  }
  return undefined; // pencere boyunca inmeye devam etti: başlangıç görülmedi
}

/**
 * @param trail şutun ve öncesinin top izi (görüntü pikseli)
 * @param rel bırakış (iz noktası, w = top genişliği)
 * @param rim çember kutusu
 * @param feet şutörün ayak noktaları (görüntü pikseli), bırakış yüksekliği için
 * @param o distanceM: saha kalibrasyonundan ayak–çember mesafesi; focalPx: biliniyorsa; imageW/H
 */
export function releaseMetrics(
  trail: TrailPoint[], rel: { t: number; x: number; y: number; w: number }, rim: Box, feet: Vec2[],
  o: {
    distanceM?: number; distanceSource?: 'court' | 'free_throw_line'; focalPx?: number; imageW: number; imageH: number;
    /** Şutörün bilek yüksekliği dizisi (iki bileğin ortalaması) ve dip toleransı (piksel). Kamera arkadayken top
     *  göğüste tutulurken gövdenin arkasında kalır; toplama anı bileklerden bulunur, yoksa toptan. */
    wrists?: { t: number; y: number }[]; wristTolPx?: number;
  },
  cfg: ReleaseConfig = DEFAULT_RELEASE,
): ReleaseMetrics {
  const out: ReleaseMetrics = {};
  let g = o.wrists?.length ? findGather(o.wrists, rel.t, o.wristTolPx ?? 20, cfg.gatherMaxMs) : undefined;
  if (g === undefined) g = findGather(trail, rel.t, cfg.gatherTolBall * Math.max(1, rel.w), cfg.gatherMaxMs);
  if (g !== undefined && rel.t - g >= 100) out.releaseMs = Math.round(rel.t - g);

  // Uçuş: yalnız serbest uçuş (bırakıştan tepeye, tepeden halka hizasına inene ya da sekene kadar) parabolü; halka
  // hizasına iniş kökü. Çember kutusu fileyi de içerir: halka kutunun üstünde (elips yüksekliği ~0,2 genişlik).
  const rimW = rim.x2 - rim.x1;
  const ringY = rim.y1 + 0.1 * rimW;
  const post = trail.filter((p) => p.t >= rel.t && p.t <= rel.t + 3000).sort((a, b) => a.t - b.t);
  if (post.length < 5) return out;
  let apex = 0;
  for (let i = 1; i < post.length; i++) if (post[i]!.y < post[apex]!.y) apex = i;
  if (post[apex]!.y >= ringY) return out; // halkanın üstüne çıkmadı
  let end = apex + 1;
  let low = post[apex]!.y;
  for (let i = apex + 1; i < post.length; i++) {
    const p = post[i]!;
    if (p.y < low - 0.3 * Math.max(1, p.w)) break; // sekme: inişin en alçağından yeniden yükseliyor
    low = Math.max(low, p.y);
    end = i + 1;
    if (p.y >= ringY) break;
  }
  if (end - apex < 3) return out;
  const q = fitQuad(post.slice(0, end), rel.t);
  if (!q || q[0] <= 0) return out;
  const rimY = ringY;
  const [a, b, c] = q;
  const disc = b * b - 4 * a * (c - rimY);
  if (disc <= 0) return out;
  const T = (-b + Math.sqrt(disc)) / (2 * a); // inen kol (y aşağı pozitif)
  if (!(T > 0.3 && T < 3)) return out;
  out.flightMs = Math.round(T * 1000);

  // Bırakış yüksekliği: ayak ile top arası, şutörün derinliğindeki ölçekle (top genişliği: bırakışta eller örtebilir,
  // ilk 150 ms'nin medyanı)
  // Top genişliği bırakış anında: top uzaklaştıkça küçülür (1/w zamanla doğrusal: derinlik doğrusal artar). İlk
  // 400 ms'ye aykırı değere dayanıklı (Theil–Sen) doğru uydurup bırakış anına uzat (bırakışta eller topu örtebilir).
  const wp = post.filter((p) => p.t <= rel.t + 400 && !p.filled && p.w > 0);
  let wRel = rel.w;
  if (wp.length >= 4) {
    const sl: number[] = [];
    for (let i = 0; i < wp.length; i++) for (let k = i + 1; k < wp.length; k++) {
      const dt = wp[k]!.t - wp[i]!.t;
      if (dt > 0) sl.push((1 / wp[k]!.w - 1 / wp[i]!.w) / dt);
    }
    sl.sort((x, y) => x - y);
    const slope = sl.length ? sl[Math.floor(sl.length / 2)]! : 0;
    const ic = wp.map((p) => 1 / p.w - slope * (p.t - rel.t)).sort((x, y) => x - y);
    const i0 = ic[Math.floor(ic.length / 2)]!;
    if (i0 > 0) wRel = 1 / i0;
  }
  if (!feet.length || wRel <= 0) return out;
  const footY = Math.max(...feet.map((p) => p.y));
  const h = ((footY - rel.y) * cfg.ballDiamM) / wRel + cfg.ankleHeightM;
  out.releaseHeightM = Math.round(h * 100) / 100;

  // Yatay mesafe
  let D = o.distanceM;
  if (D !== undefined) out.distanceSource = o.distanceSource ?? 'court';
  else {
    const f = o.focalPx ?? (Math.max(o.imageW, o.imageH) * cfg.defaultFocal35) / 36;
    const zRim = (f * cfg.rimDiamM) / rimW, zRel = (f * cfg.ballDiamM) / wRel;
    const cx = o.imageW / 2;
    const xRim = (((rim.x1 + rim.x2) / 2 - cx) * cfg.rimDiamM) / rimW, xRel = ((rel.x - cx) * cfg.ballDiamM) / wRel;
    D = Math.hypot(zRim - zRel, xRim - xRel);
    out.distanceSource = o.focalPx ? 'size_focal' : 'size_assumed_focal';
  }
  out.distanceM = Math.round(D * 100) / 100;
  if (h < cfg.minReleaseHeightM || h > cfg.maxReleaseHeightM || !(D > 0.5)) return out;

  const vy = (cfg.rimHeightM - h + (cfg.g * T * T) / 2) / T;
  out.apexM = Math.round((h + (vy * vy) / (2 * cfg.g)) * 100) / 100;
  // Görüntüden tepe: halkanın üstündeki piksel farkı, çember ölçeğiyle; tepe noktası çemberden kameraya daha yakın
  // olduğu için derinlik oranıyla düzeltilir (Z ∝ çap / genişlik; oran odaktan bağımsız). Tepe yatayda yolun tA/T'sinde.
  const tA = -b / (2 * a);
  const zRelU = cfg.ballDiamM / wRel, zRimU = cfg.rimDiamM / rimW;
  const zApexU = zRelU + (zRimU - zRelU) * Math.min(1, Math.max(0, tA / T));
  const yA = c - (b * b) / (4 * a);
  out.apexImgM = Math.round((cfg.rimHeightM + ((ringY - yA) * cfg.rimDiamM) / rimW * (zApexU / zRimU)) * 100) / 100;
  const ratio = out.apexM / out.apexImgM;
  if (ratio < cfg.minApexRatio || ratio > cfg.maxApexRatio) return out;

  const vx = D / T;
  out.angleDeg = Math.round((Math.atan2(vy, vx) * 180) / Math.PI * 10) / 10;
  out.speedMps = Math.round(Math.hypot(vx, vy) * 10) / 10;
  return out;
}
