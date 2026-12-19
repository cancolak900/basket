import { Platform } from 'react-native';

/**
 * Kamera odağı (piksel): bırakış/giriş açısı, bırakış ve tepe yüksekliğinde mesafe, yaydan saha kalibrasyonu buna bağlı.
 *
 * Kaynak sırası:
 * 1. `intrinsics`: VisionCamera'nın karedeki iç parametre matrisi (yalnız iOS). Video formatının kırpmasını da içerir.
 * 2. `device`: cihazın 35 mm karşılığı odağı (VisionCamera `focalLength`, iOS 26+). Android'de bu alan lensin gerçek
 *    milimetresi (ör. 5,6 mm), sensör boyu verilmediği için 35 mm karşılığına çevrilemez: kullanılmaz.
 * 3. `assumed`: tipik ana kamera 26 mm.
 */
export type FocalSource = 'intrinsics' | 'device' | 'assumed';
export type Focal = { px: number; f35: number; source: FocalSource };

/** 35 mm karşılığı köşegene göre (43,27 mm); 4:3 sensörde uzun kenar 43,27 × 4/5 = 34,6 mm, 16:9 video uzun kenarı korur. */
export const F35_LONG_EDGE_MM = (43.27 * 4) / 5;
export const ASSUMED_FOCAL35 = 26;

const sane35 = (f: number | undefined): f is number => f !== undefined && f > 10 && f < 80;

/** VisionCamera `focalLength`: yalnız iOS'ta 35 mm karşılığı. */
export function deviceFocal35(focalLength: number | undefined): number | undefined {
  return Platform.OS === 'ios' && sane35(focalLength) ? focalLength : undefined;
}

/**
 * @param ratio iç parametre matrisinden odak / uzun kenar (fx / max(w, h)); yoksa 0 ya da undefined
 * @param focal35 cihazın 35 mm karşılığı (deviceFocal35'ten geçmiş)
 */
export function resolveFocal(o: { ratio?: number; focal35?: number }, w: number, h: number): Focal {
  const long = Math.max(w, h);
  if (o.ratio && sane35(o.ratio * F35_LONG_EDGE_MM)) return { px: o.ratio * long, f35: o.ratio * F35_LONG_EDGE_MM, source: 'intrinsics' };
  if (sane35(o.focal35)) return { px: (o.focal35 / F35_LONG_EDGE_MM) * long, f35: o.focal35, source: 'device' };
  return { px: (ASSUMED_FOCAL35 / F35_LONG_EDGE_MM) * long, f35: ASSUMED_FOCAL35, source: 'assumed' };
}

/** Karedeki iç parametre matrisinden (sütun öncelikli 3x3) odak / uzun kenar; yoksa 0. Worklet içinde çağrılır. */
export function intrinsicRatio(m: number[] | undefined, w: number, h: number): number {
  'worklet';
  if (!m || m.length < 5) return 0;
  const f = (m[0]! + m[4]!) / 2;
  const r = f / Math.max(w, h);
  return r > 0.3 && r < 3 ? r : 0;
}
