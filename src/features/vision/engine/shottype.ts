/* eslint-disable @typescript-eslint/array-type -- hoopsight kod stili */
// OTOMATİK KOPYA: hoopsight/engine/src/shottype.ts @ 1a1d279. Elle düzenlemeyin; tools/app/sync_engine.sh ile güncelleyin.
// Brief §4.3 (P6): atış türü — turnike ve smaç. Poz modeli gelene kadar top izi, çember ve oyuncu kutusundan kurallar.
//
// Ölçüler çember genişliği (w) cinsinden, ölçekten ve kamera uzaklığından bağımsız:
//   uçuş     bırakıştan çember düzlemine kadar geçen süre (smaç kısa; turnike panyadan ~1 sn, uzaktan şut 1–2 sn)
//   tepe     topun çemberin üst kenarının ne kadar üstüne çıktığı: en iyi ayırıcı (warmup: turnike 0,3–1,05;
//            serbest atış 2,2; üçlük 2,6–3,9; smaçta neredeyse hiç)
//   bırakış  bırakış noktasının çember merkezine göre yüksekliği (smaçta çember hizasında ya da üstünde)
//   yakınlık oyuncu kutusu boyu / w: pota dibindeki oyuncu (kollar yukarıda) ~5–7 w; öne gelen oyuncu çok daha
//            büyük görünür. Saha kalibrasyonu varsa ayakların potaya uzaklığı (metre) kullanılır.

export type ShotTypeConfig = {
  /** Pota dibi: kutu boyu / w en çok bu, kutu merkezi çembere yatayda en çok nearDxRim × w. */
  nearBoxRim: number;
  nearDxRim: number;
  /** Kalibrasyon varsa: ayakların potaya uzaklığı en çok bu (metre). */
  nearFeetM: number;
  /** Bırakış çembere varıştan en az bu kadar önce (0 = top çemberin üstündeyken hâlâ elde: serbest atışta
   *  kamera arkadayken baş üstündeki top çemberin üstünde görünür; atış değil). */
  layupMinFlightMs: number;
  layupMaxApexRim: number;
  dunkMaxFlightMs: number;
  /** Bırakış noktası çember merkezinden en çok bu × w aşağıda (negatif = altta). */
  dunkMinReleaseRim: number;
  dunkMaxApexRim: number;
};

export const DEFAULT_SHOT_TYPE: ShotTypeConfig = {
  nearBoxRim: 7.5, nearDxRim: 3, nearFeetM: 2.5,
  layupMinFlightMs: 100, layupMaxApexRim: 1.5,
  dunkMaxFlightMs: 400, dunkMinReleaseRim: -0.3, dunkMaxApexRim: 1,
};

type Box = { x1: number; y1: number; x2: number; y2: number };

export type ShotTypeFeatures = {
  /** Bırakıştan çember düzlemine (ms). */
  flightMs: number;
  /** Tepe: çemberin üst kenarının üstünde, w cinsinden (+ yukarı). */
  apexRim: number;
  /** Bırakış noktası çember merkezine göre, w cinsinden (+ yukarı). */
  releaseRim: number;
  /** Bırakıştaki oyuncu kutusu boyu / w ve kutu merkezinin çembere yatay uzaklığı / w. */
  boxRim: number;
  dxRim: number;
  /** Ayakların potaya uzaklığı (metre; kalibrasyon varsa). */
  feetM?: number;
};

export type ShotTypeDecision = { type: 'jump_shot' | 'layup' | 'dunk'; near: boolean; features: ShotTypeFeatures };

const r2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Özellikler: iz [t, x, y] (görüntü pikseli), bırakış (iz noktası + o andaki oyuncu kutusu), çember düzlemine varış anı.
 * Bırakış bulunamadıysa null (tür jump_shot kalır).
 */
export function shotTypeFeatures(
  track: Array<[number, number, number]>, release: { t: number; x: number; y: number; box: Box } | undefined,
  rim: Box, tCross: number, feetM?: number,
): ShotTypeFeatures | null {
  if (!release) return null;
  const w = rim.x2 - rim.x1;
  const cx = (rim.x1 + rim.x2) / 2, cy = (rim.y1 + rim.y2) / 2;
  let apexY = release.y;
  for (const [t, , y] of track) if (t >= release.t && t <= tCross && y < apexY) apexY = y;
  const b = release.box;
  return {
    flightMs: Math.max(0, tCross - release.t),
    apexRim: r2((rim.y1 - apexY) / w),
    releaseRim: r2((cy - release.y) / w),
    boxRim: r2((b.y2 - b.y1) / w),
    dxRim: r2(Math.abs((b.x1 + b.x2) / 2 - cx) / w),
    ...(feetM !== undefined ? { feetM: r2(feetM) } : {}),
  };
}

export function classifyShotType(f: ShotTypeFeatures, cfg: ShotTypeConfig = DEFAULT_SHOT_TYPE): ShotTypeDecision {
  const near = f.feetM !== undefined ? f.feetM <= cfg.nearFeetM : f.boxRim <= cfg.nearBoxRim && f.dxRim <= cfg.nearDxRim;
  if (near && f.flightMs <= cfg.dunkMaxFlightMs && f.releaseRim >= cfg.dunkMinReleaseRim && f.apexRim <= cfg.dunkMaxApexRim) {
    return { type: 'dunk', near, features: f };
  }
  if (near && f.flightMs >= cfg.layupMinFlightMs && f.apexRim <= cfg.layupMaxApexRim) return { type: 'layup', near, features: f };
  return { type: 'jump_shot', near, features: f };
}
