// OTOMATİK KOPYA: hoopsight/engine/src/threepoint.ts @ b951341. Elle düzenlemeyin; tools/app/sync_engine.sh ile güncelleyin.
// Brief §4.1: üçlük mü ikilik mi. Bu dosya mesafe yolunu uygular (çizgi görünmüyorsa):
// iki ayağın potaya en yakın noktası R = threePoint.radiusM'ye göre; bant = max(minBandM, bandSigmaK × σ).
// Çizgi yolu (çizgi görünüyorsa, kalibrasyonsuz) lines.ts'de; motor önce onu dener (engine.ts decidePoints).

import { distanceSigmaM, type CourtCalibration } from './calibration';
import { applyHomography } from './geometry';
import type { Vec2 } from './types';

export type ThreePointConfig = {
  radiusM: number;
  minBandM: number;
  bandSigmaK: number;
  /** Çizgi kararında bant (1080p piksel; görüntü yüksekliğiyle ölçeklenir). */
  lineBandPx?: number;
};

export type PointsDecision = {
  /** 2, 3 ya da null (belirsiz: şut geçersiz, hak harcanmaz). */
  points: 2 | 3 | null;
  method: 'distance' | 'line';
  /** Potaya en yakın ayağın mesafesi (metre). */
  distanceM: number;
  bandM: number;
  /** Ayak noktaları saha koordinatında (metre). */
  feetCourt: Vec2[];
};

/** Ayak noktaları (görüntü pikseli) -> 2/3 kararı, mesafe yoluyla. */
export function decidePointsByDistance(feetPx: Vec2[], cal: CourtCalibration, cfg: ThreePointConfig): PointsDecision | null {
  if (!feetPx.length) return null;
  const feetCourt = feetPx.map((p) => applyHomography(cal.H, p));
  let i = 0;
  feetCourt.forEach((p, k) => { if (Math.hypot(p.x, p.y) < Math.hypot(feetCourt[i]!.x, feetCourt[i]!.y)) i = k; });
  const distanceM = Math.hypot(feetCourt[i]!.x, feetCourt[i]!.y);
  const bandM = Math.max(cfg.minBandM, cfg.bandSigmaK * distanceSigmaM(feetPx[i]!, cal));
  const points = distanceM > cfg.radiusM + bandM ? 3 : distanceM < cfg.radiusM - bandM ? 2 : null;
  return { points, method: 'distance', distanceM, bandM, feetCourt };
}
