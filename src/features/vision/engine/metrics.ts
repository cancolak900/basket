/* eslint-disable @typescript-eslint/array-type -- hoopsight kod stili */
// OTOMATİK KOPYA: hoopsight/engine/src/metrics.ts @ f0f0cfb. Elle düzenlemeyin; tools/app/sync_engine.sh ile güncelleyin.
// §6 metrikleri: olayları etiketlerle eşleştirir, güven sınırlarıyla raporlar.

import { conservativeBounds } from './stats';
import type { ShotEvent, ZoneCode } from './types';

export type LabelShot = {
  /** Çember anı, oyun başından ms. */
  t: number;
  made: boolean;
  zone: ZoneCode | null;
  /** Küme kimliği (saha); bootstrap için. */
  court: string;
  lineTouch?: boolean;
};

export type Metrics = ReturnType<typeof computeMetrics>;

export function matchShots(events: ShotEvent[], labels: LabelShot[], tolMs = 1500) {
  const used = new Set<number>();
  const pairs: Array<{ label: LabelShot; event?: ShotEvent }> = [];
  for (const l of labels) {
    let bi = -1, bd = Infinity;
    events.forEach((e, i) => {
      const d = Math.abs(e.t - l.t);
      if (!used.has(i) && d <= tolMs && d < bd) { bd = d; bi = i; }
    });
    if (bi >= 0) used.add(bi);
    pairs.push({ label: l, event: bi >= 0 ? events[bi] : undefined });
  }
  const falsePositives = events.filter((_, i) => !used.has(i));
  return { pairs, falsePositives };
}

export function computeMetrics(events: ShotEvent[], labels: LabelShot[]) {
  const { pairs, falsePositives } = matchShots(events, labels);
  const matched = pairs.filter((p) => p.event);
  const isAmb = (e: ShotEvent) => !!e.ambiguity?.length;

  // Basket/ıska: belirsizler hariç ve belirsizler hatalı sayılarak (§6).
  const madeExcl = matched.filter((p) => !isAmb(p.event!)).map((p) => ({ cluster: p.label.court, ok: p.event!.made === p.label.made }));
  const madeIncl = matched.map((p) => ({ cluster: p.label.court, ok: !isAmb(p.event!) && p.event!.made === p.label.made }));
  // Yanlış basket: gerçek ıskalarda basket denmesi.
  const falseMake = matched.filter((p) => !p.label.made).map((p) => ({ cluster: p.label.court, ok: p.event!.made }));
  const zone = matched.filter((p) => p.event!.valid).map((p) => ({ cluster: p.label.court, ok: p.event!.zone === p.label.zone }));
  const lineTouch = matched.filter((p) => p.label.lineTouch).map((p) => ({ cluster: p.label.court, ok: p.event!.violation === 'line_touch' }));

  return {
    labels: labels.length,
    detected: matched.length,
    missedShots: labels.length - matched.length,
    falsePositives: falsePositives.length,
    ambiguousRate: matched.length ? matched.filter((p) => isAmb(p.event!)).length / matched.length : 0,
    madeAccuracyExclAmbiguous: conservativeBounds(madeExcl),
    madeAccuracyAmbiguousAsWrong: conservativeBounds(madeIncl),
    falseMakeRate: conservativeBounds(falseMake),
    zoneAccuracy: conservativeBounds(zone),
    lineTouchSensitivity: conservativeBounds(lineTouch),
  };
}
