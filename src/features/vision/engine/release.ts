// OTOMATİK KOPYA: hoopsight/engine/src/release.ts @ 927d7d4. Elle düzenlemeyin; tools/app/sync_engine.sh ile güncelleyin.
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
import type { ReleaseDiag, ReleaseSkip } from './debuglog';

/** 35 mm eşdeğeri köşegene göre (43,27 mm): 4:3 telefon sensöründe uzun kenar 43,27 × 4/5 ≈ 34,6 mm (16:9 video uzun
 *  kenarı korur). Eskiden 36 mm (3:2 film genişliği) alınıyordu: odak ~%4 küçük çıkıyordu. */
export const FOCAL35_LONG_EDGE_MM = (43.27 * 4) / 5;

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
  /** Odak bilinmiyorsa 35 mm eşdeğeri (telefon ana kamerası ~26 mm). Uygulama gerçek odağı `focalPx` ile verir
   *  (iOS: karedeki iç parametre matrisi). */
  defaultFocal35: number;
  /** Serbest uçuş sürekliliği: iki gerçek iz noktası arası en uzun boşluk (ms), en büyük top hızı (m/sn, top
   *  genişliğiyle piksele), ardışık top genişliği oranı; aşılırsa iz orada kesilir (başka top, fileden sonra yer). */
  maxGapMs: number;
  maxBallSpeedMps: number;
  maxWidthRatio: number;
  /** İnişte adım bu orandan fazla küçülürse (top yavaşladı: çembere değdi, üstünde yuvarlanıyor) serbest uçuş biter. */
  contactDecel: number;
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
  maxGapMs: 250,
  maxBallSpeedMps: 18,
  maxWidthRatio: 1.6,
  contactDecel: 0.3,
};

export type ReleaseMetrics = {
  /** Toplama/dip anından bırakışa (ms). */
  releaseMs?: number;
  /** Bırakıştan topun çember yüksekliğine inişine (ms). */
  flightMs?: number;
  angleDeg?: number;
  speedMps?: number;
  /** Topun çembere giriş açısı (halka hizasında, yatayla; derece). Açı ölçülen şutlarda. */
  entryAngleDeg?: number;
  /** Topun en yüksek noktası (yerden, metre); açı ölçülen (tepe testi geçen) şutlarda. */
  peakHeightM?: number;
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
    /** Bırakış pozdan (top yükselişte görülmedi): bırakıştan ilk iz noktasına süreklilik aranmaz. */
    relFromPose?: boolean;
  },
  cfg: ReleaseConfig = DEFAULT_RELEASE,
  /** Doldurulursa ölçülemeyen adımın nedeni (hata kaydı). */
  diag: ReleaseDiag = {},
): ReleaseMetrics {
  const out: ReleaseMetrics = {};
  const skip = (why: ReleaseSkip): ReleaseMetrics => { diag.skip = why; return out; };
  let g = o.wrists?.length ? findGather(o.wrists, rel.t, o.wristTolPx ?? 20, cfg.gatherMaxMs) : undefined;
  diag.gather = g !== undefined ? 'wrists' : 'none';
  if (g === undefined) {
    g = findGather(trail, rel.t, cfg.gatherTolBall * Math.max(1, rel.w), cfg.gatherMaxMs);
    if (g !== undefined) diag.gather = 'ball';
  }
  if (g !== undefined && rel.t - g >= 100) out.releaseMs = Math.round(rel.t - g);
  else diag.gather = 'none';

  // Uçuş: yalnız serbest uçuş (bırakıştan tepeye, tepeden halka hizasına inene ya da sekene kadar) parabolü; halka
  // hizasına iniş kökü. Çember kutusu fileyi de içerir: halka kutunun üstünde (elips yüksekliği ~0,2 genişlik).
  const rimW = rim.x2 - rim.x1;
  const ringY = rim.y1 + 0.1 * rimW;
  const all = trail.filter((p) => p.t >= rel.t && p.t <= rel.t + 3000).sort((a, b) => a.t - b.t);
  // Süreklilik: boşlukta, imkânsız sıçramada ya da ani boyut değişiminde kes (başka top; fileden sonra yerde görülen top)
  const post: TrailPoint[] = all.slice(0, 1);
  for (let i = 1; i < all.length; i++) {
    const a = post[post.length - 1]!, b = all[i]!;
    const dt = b.t - a.t;
    const wAvg = Math.max(1, (a.w + b.w) / 2);
    const vMax = (cfg.maxBallSpeedMps * wAvg) / cfg.ballDiamM / 1000; // piksel/ms
    // Top kadrajın üstünden çıkıp yine üstten döndüyse boşluk gerçek uçuştur (tepe kadraj dışında)
    // (geri girişte dedektör topu biraz geç bulabilir); üst kenarda kutu kesik, boyut güvenilmez
    const overTop = a.y < 2 * Math.max(1, a.w) && b.y < 5 * Math.max(1, b.w);
    const atTop = Math.min(a.y, b.y) < 1.5 * Math.max(1, a.w, b.w);
    const jump = !overTop && Math.hypot(b.x - a.x, b.y - a.y) > vMax * dt + wAvg;
    const sized = dt <= 100 && !atTop && !a.filled && !b.filled && a.w > 0 && b.w > 0 && Math.max(a.w / b.w, b.w / a.w) > cfg.maxWidthRatio;
    const first = o.relFromPose && post.length === 1;
    if (!first && ((dt > cfg.maxGapMs && !overTop) || jump || sized)) {
      if (post.length === 1) diag.relJump = true;
      break;
    }
    post.push(b);
  }
  diag.postPts = post.length;
  if (diag.relJump) return skip('release_jump');
  if (post.length < 5) return skip('short_trail');
  let apex = 0;
  for (let i = 1; i < post.length; i++) if (post[i]!.y < post[apex]!.y) apex = i;
  if (post[apex]!.y >= ringY) return skip('apex_below_ring');
  let end = apex + 1;
  let low = post[apex]!.y;
  for (let i = apex + 1; i < post.length; i++) {
    const p = post[i]!;
    if (p.y < low - 0.3 * Math.max(1, p.w)) break; // sekme: inişin en alçağından yeniden yükseliyor
    // Değme: iniş adımı birden küçüldü (yerçekimiyle büyümeliydi): çembere değdi ya da üstünde yuvarlanıyor
    const atRim = Math.abs(p.y - ringY) < 0.6 * rimW && Math.abs(p.x - (rim.x1 + rim.x2) / 2) < 1.2 * rimW;
    if (atRim && i >= apex + 2) {
      const prevDy = post[i - 1]!.y - post[i - 2]!.y, dy = p.y - post[i - 1]!.y;
      if (prevDy >= 0.08 * Math.max(1, p.w) && dy < cfg.contactDecel * prevDy) break;
    }
    low = Math.max(low, p.y);
    end = i + 1;
    if (p.y >= ringY) break;
  }
  diag.descentPts = end - apex - 1;
  if (end - apex < 3) return skip('short_descent');
  const q = fitQuad(post.slice(0, end), rel.t);
  if (!q || q[0] <= 0) return skip('bad_fit');
  const rimY = ringY;
  const [a, b, c] = q;
  const disc = b * b - 4 * a * (c - rimY);
  if (disc <= 0) return skip('bad_fit');
  const T = (-b + Math.sqrt(disc)) / (2 * a); // inen kol (y aşağı pozitif)
  diag.flightMs = Math.round(T * 1000);
  if (!(T > 0.3 && T < 3)) return skip('flight_out_of_range');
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
  if (!feet.length || wRel <= 0) return skip('no_feet');
  const footY = Math.max(...feet.map((p) => p.y));
  const h = ((footY - rel.y) * cfg.ballDiamM) / wRel + cfg.ankleHeightM;
  diag.heightM = Math.round(h * 100) / 100;
  // Aralık dışıysa (yanlış ayak ya da top) yükseklik olaya yazılmaz
  if (h >= cfg.minReleaseHeightM && h <= cfg.maxReleaseHeightM) out.releaseHeightM = diag.heightM;

  // Yatay mesafe
  let D = o.distanceM;
  if (D !== undefined) out.distanceSource = o.distanceSource ?? 'court';
  else {
    const f = o.focalPx ?? (Math.max(o.imageW, o.imageH) * cfg.defaultFocal35) / FOCAL35_LONG_EDGE_MM;
    const zRim = (f * cfg.rimDiamM) / rimW, zRel = (f * cfg.ballDiamM) / wRel;
    const cx = o.imageW / 2;
    const xRim = (((rim.x1 + rim.x2) / 2 - cx) * cfg.rimDiamM) / rimW, xRel = ((rel.x - cx) * cfg.ballDiamM) / wRel;
    D = Math.hypot(zRim - zRel, xRim - xRel);
    out.distanceSource = o.focalPx ? 'size_focal' : 'size_assumed_focal';
  }
  out.distanceM = Math.round(D * 100) / 100;
  if (h < cfg.minReleaseHeightM || h > cfg.maxReleaseHeightM || !(D > 0.5)) return skip('height_out_of_range');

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
  diag.apexRatio = Math.round(ratio * 100) / 100;
  if (ratio < cfg.minApexRatio || ratio > cfg.maxApexRatio) return skip('apex_mismatch');

  const vx = D / T;
  out.angleDeg = Math.round((Math.atan2(vy, vx) * 180) / Math.PI * 10) / 10;
  out.speedMps = Math.round(Math.hypot(vx, vy) * 10) / 10;
  // Giriş: halka hizasında dikey hız g·T − vy (aşağı), yatay hız aynı
  out.entryAngleDeg = Math.round((Math.atan2(cfg.g * T - vy, vx) * 180) / Math.PI * 10) / 10;
  out.peakHeightM = out.apexM;
  return out;
}
