// OTOMATİK KOPYA: hoopsight/engine/src/geometry.ts @ f0f0cfb. Elle düzenlemeyin; tools/app/sync_engine.sh ile güncelleyin.
// Saha geometrisi (brief §4). Saha koordinatı metre: orijin = çember izdüşümü,
// +x = oyuncunun sağı (potaya bakarken), +y = dip çizgiden sahaya doğru.

import type { EngineConfig } from './config';
import type { Vec2 } from './types';

export function applyHomography(H: number[], p: Vec2): Vec2 {
  const w = H[6]! * p.x + H[7]! * p.y + H[8]!;
  return { x: (H[0]! * p.x + H[1]! * p.y + H[2]!) / w, y: (H[3]! * p.x + H[4]! * p.y + H[5]!) / w };
}

/** Açı (derece): 0 = sağ dip çizgi, 90 = tepe, 180 = sol dip çizgi. Dip çizgi gerisi 0/180'e kırpılır. */
export function courtAngleDeg(p: Vec2): number {
  const a = (Math.atan2(p.y, p.x) * 180) / Math.PI;
  if (a < -90) return 180; // sol, çemberin gerisi
  if (a < 0) return 0; // sağ, çemberin gerisi
  return a;
}

/** Üçlük çizgisine işaretli uzaklık (çizgi merkezine göre): + dışarı, - içeri. */
export function signedDistToThree(p: Vec2, court: EngineConfig['court']): number {
  const R = court.threePointRadius;
  const cx = court.threePointCornerX;
  const yJoin = Math.sqrt(R * R - cx * cx);
  if (p.y <= yJoin) return Math.abs(p.x) - cx;
  return Math.hypot(p.x, p.y) - R;
}

export function inPaint(p: Vec2, court: EngineConfig['court']): boolean {
  return Math.abs(p.x) <= court.paintHalfWidth && p.y <= court.freeThrowLineY && p.y >= -court.rimToBaseline;
}

/** Serbest atış çizgisine işaretli uzaklık: + geride (sahaya doğru), - çizginin önünde. */
export function signedDistToFreeThrow(p: Vec2, court: EngineConfig['court']): number {
  return p.y - court.freeThrowLineY;
}

export function inFreeThrowCircle(p: Vec2, court: EngineConfig['court']): boolean {
  return Math.hypot(p.x, p.y - court.freeThrowLineY) <= court.freeThrowCircleRadius;
}

export function midpoint(pts: Vec2[]): Vec2 {
  let x = 0, y = 0;
  for (const p of pts) { x += p.x; y += p.y; }
  return { x: x / pts.length, y: y / pts.length };
}
