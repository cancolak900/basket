// OTOMATİK KOPYA: hoopsight/engine/src/zones.ts @ f0f0cfb. Elle düzenlemeyin; tools/app/sync_engine.sh ile güncelleyin.
// P8: bölge ve çizgi kararı (brief §4, §5). Kural kalibre saha geometrisinden gelir, model değil.

import type { EngineConfig } from './config';
import {
  courtAngleDeg, inFreeThrowCircle, inPaint, midpoint, signedDistToFreeThrow, signedDistToThree,
} from './geometry';
import type { Ambiguity, LineState, ShotType, Vec2, Violation, ZoneCode } from './types';

export type ZoneDecision = {
  zone: ZoneCode | null;
  valid: boolean;
  violation?: Violation;
  line: LineState;
  conf: number;
  ambiguity: Ambiguity[];
};

/**
 * Çizgiye göre ayak durumu. d = çizgi merkezine işaretli uzaklık (+ = doğru taraf).
 * Geometri çizgiye yakınsa ve görüntü örtme testi (lineObservation) varsa, o belirleyicidir.
 */
function lineStateOf(ds: number[], cfg: EngineConfig, obs?: LineState): LineState {
  const hw = cfg.court.lineWidth / 2;
  const unc = cfg.zones.lineUncertainM;
  const near = ds.some((d) => Math.abs(d) <= hw + unc + cfg.zones.imageTestRangeM);
  if (obs && near) return obs;
  if (ds.some((d) => d <= hw)) return 'on_or_inside';
  if (ds.some((d) => d <= hw + unc)) return 'uncertain';
  return 'behind';
}

function failed(line: LineState, violation: Violation, amb: Ambiguity[]): ZoneDecision {
  return { zone: null, valid: false, violation, line, conf: 0, ambiguity: amb };
}

/** Açı bölgesini sınır bandı kuralıyla seçer. null = tam sınırda (geçersiz). */
function angleZone(feet: Vec2[], cfg: EngineConfig): { name: string; margin: number } | null {
  const zones = cfg.zones.angles;
  const a = courtAngleDeg(midpoint(feet));
  const idxOf = (deg: number) => {
    const i = zones.findIndex((z) => deg >= z.from && deg < z.to);
    return i < 0 ? zones.length - 1 : i;
  };
  let i = idxOf(a);
  const z = zones[i]!;
  const margin = Math.min(i > 0 ? a - z.from : Infinity, i < zones.length - 1 ? z.to - a : Infinity);
  if (margin <= cfg.zones.boundaryBandDeg) {
    // Sınır bandı: ayak noktalarının çoğunun olduğu bölge; eşitlikte geçersiz.
    const counts = new Map<number, number>();
    for (const f of feet) {
      const j = idxOf(courtAngleDeg(f));
      counts.set(j, (counts.get(j) ?? 0) + 1);
    }
    const sorted = [...counts.entries()].sort((p, q) => q[1] - p[1]);
    if (sorted.length > 1 && sorted[0]![1] === sorted[1]![1]) return null;
    i = sorted[0]![0];
  }
  return { name: zones[i]!.name, margin };
}

export function classifyZone(
  feet: Vec2[], shotType: ShotType, cfg: EngineConfig, lineObservation?: LineState,
): ZoneDecision {
  if (!feet.length) return failed('uncertain', 'zone_uncertain', ['no_feet']);
  const court = cfg.court;

  if (shotType === 'free_throw') {
    const line = lineStateOf(feet.map((f) => signedDistToFreeThrow(f, court)), cfg, lineObservation);
    if (line === 'on_or_inside') return failed(line, 'line_touch', []);
    if (line === 'uncertain') return failed(line, 'zone_uncertain', ['line_uncertain']);
    if (!feet.every((f) => inFreeThrowCircle(f, court))) return failed(line, 'zone_not_allowed', []);
    return { zone: 'SERBEST', valid: true, line, conf: 1, ambiguity: [] };
  }

  const d3 = feet.map((f) => signedDistToThree(f, court));
  const hw = court.lineWidth / 2;
  const unc = cfg.zones.lineUncertainM;
  const outside = d3.every((d) => d > hw + unc);
  const inside = d3.every((d) => d < -(hw + unc));

  let line: LineState;
  let suffix: '_3' | '_2' | null;
  if (outside || (!inside && d3.every((d) => d > 0))) {
    // Üçlük tarafı: çizgi kararı (görüntü testi önceliklidir).
    line = lineStateOf(d3, cfg, lineObservation);
    if (line === 'on_or_inside') return failed(line, 'line_touch', []);
    if (line === 'uncertain') return failed(line, 'zone_uncertain', ['line_uncertain']);
    if (Math.max(...d3) > cfg.zones.maxBeyondThreeM) return { zone: null, valid: true, line, conf: 1, ambiguity: [] };
    suffix = '_3';
  } else if (inside) {
    line = 'on_or_inside'; // üçlük çizgisine göre içeride
    if (feet.some((f) => inPaint({ x: Math.abs(f.x) - hw, y: f.y - hw }, court))) {
      return { zone: null, valid: true, line, conf: 1, ambiguity: [] }; // boyalı alan (turnike/smaç)
    }
    suffix = '_2';
  } else if (d3.some((d) => Math.abs(d) <= hw)) {
    return failed('on_or_inside', 'line_touch', []);
  } else {
    return failed('uncertain', 'zone_uncertain', ['line_uncertain']);
  }

  const az = angleZone(feet, cfg);
  if (!az) return failed(line, 'zone_uncertain', ['zone_boundary']);
  const band = cfg.zones.boundaryBandDeg;
  const conf = Math.min(1, 0.5 + 0.5 * Math.min(1, az.margin / (2 * band)));
  return { zone: (az.name + suffix) as ZoneCode, valid: true, line, conf, ambiguity: [] };
}
