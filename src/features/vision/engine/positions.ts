// OTOMATİK KOPYA: hoopsight/engine/src/positions.ts @ e4a6902. Elle düzenlemeyin; tools/app/sync_engine.sh ile güncelleyin.
// Brief §4.2: şutun atıldığı konum. Saha koordinatından (metre; orijin = çember izdüşümü, +y sahaya doğru,
// +x potaya bakan oyuncunun sağı) yedi konum: pota altı, serbest atış ve beş açı dilimi.
// Saha koordinatı kalibrasyondan gelir: pota altı adımı ya da üçlük yayı (calibrateFromArc).

import type { ZoneAngle } from './config';
import type { Vec2 } from './types';

export type PositionCode = 'POTA_ALTI' | 'SERBEST' | 'SAG_KOSE' | 'SAG_FORVET' | 'TEPE' | 'SOL_FORVET' | 'SOL_KOSE';

export type PositionsConfig = {
  /** Potaya bundan yakın: pota altı. */
  potaAltiM: number;
  /** Serbest atış: potaya distanceM ± toleranceM ve açı fromDeg..toDeg. */
  serbest: { distanceM: number; toleranceM: number; fromDeg: number; toDeg: number };
  /** Açı dilimleri, potadan bakışla 0° sağ dip çizgi, 180° sol dip çizgi; 0..180'i boşluksuz kaplar. */
  angles: ZoneAngle[];
  /** Dilim sınırına bundan yakınsa ayakların çoğunluğu; eşitlikte belirsiz. */
  boundaryBandDeg: number;
};

export type PositionDecision = {
  position: PositionCode | null;
  /** Ayakların orta noktasının açısı (derece) ve potaya uzaklığı (metre). */
  angleDeg: number;
  distanceM: number;
  reason?: 'boundary';
};

/** 0 = sağ dip çizgi, 90 = tepe, 180 = sol dip çizgi; dip çizgi gerisi 0/180'e kırpılır. */
function angleOf(p: Vec2): number {
  const a = (Math.atan2(p.y, p.x) * 180) / Math.PI;
  if (a < -90) return 180;
  if (a < 0) return 0;
  return a;
}

export function decidePosition(feetCourt: Vec2[], cfg: PositionsConfig): PositionDecision | null {
  if (!feetCourt.length) return null;
  const m = { x: 0, y: 0 };
  for (const f of feetCourt) { m.x += f.x / feetCourt.length; m.y += f.y / feetCourt.length; }
  const angleDeg = angleOf(m);
  const distanceM = Math.hypot(m.x, m.y);
  const base = { angleDeg: Math.round(angleDeg * 10) / 10, distanceM: Math.round(distanceM * 100) / 100 };
  if (distanceM < cfg.potaAltiM) return { position: 'POTA_ALTI', ...base };
  const s = cfg.serbest;
  if (Math.abs(distanceM - s.distanceM) <= s.toleranceM && angleDeg >= s.fromDeg && angleDeg <= s.toDeg) {
    return { position: 'SERBEST', ...base };
  }
  const zs = cfg.angles;
  const idx = (deg: number) => { const i = zs.findIndex((z) => deg >= z.from && deg < z.to); return i < 0 ? zs.length - 1 : i; };
  let i = idx(angleDeg);
  const z = zs[i]!;
  const margin = Math.min(i > 0 ? angleDeg - z.from : Infinity, i < zs.length - 1 ? z.to - angleDeg : Infinity);
  if (margin <= cfg.boundaryBandDeg) {
    // Sınır bandı: ayakların çoğunun düştüğü dilim; eşitlikte belirsiz.
    const n = new Map<number, number>();
    for (const f of feetCourt) { const j = idx(angleOf(f)); n.set(j, (n.get(j) ?? 0) + 1); }
    const sorted = [...n.entries()].sort((p, q) => q[1] - p[1]);
    if (sorted.length > 1 && sorted[0]![1] === sorted[1]![1]) return { position: null, ...base, reason: 'boundary' };
    i = sorted[0]![0];
  }
  return { position: zs[i]!.name as PositionCode, ...base };
}
