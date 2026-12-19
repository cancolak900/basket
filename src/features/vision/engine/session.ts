// OTOMATİK KOPYA: hoopsight/engine/src/session.ts @ 927d7d4. Elle düzenlemeyin; tools/app/sync_engine.sh ile güncelleyin.
// Seans özeti (yol haritası Aşama 3): şut olaylarından saf hesap. Uygulamanın seans sonu ekranı ve canlı site için.

import type { ShotEvent, ShotType } from './types';

export type Tally = { shots: number; made: number; pct: number };
export type Spread = { n: number; mean: number; sd: number; min: number; max: number };

export type SessionSummary = Tally & {
  byType: Partial<Record<ShotType, Tally>>;
  /** 2'lik / 3'lük (karar verilebilenler). */
  byPoints: { 2?: Tally; 3?: Tally };
  /** Şut konumu (saha kalibrasyonu olan şutlar). */
  byPosition: Record<string, Tally>;
  /** Bırakma ölçülerinin dağılımı (ölçülen şutlarda). sd küçükse şut tutarlı. */
  release: { angleDeg?: Spread; releaseMs?: Spread; releaseHeightM?: Spread; entryAngleDeg?: Spread; peakHeightM?: Spread };
  /** İlk yarı / son yarı (şut sırasına göre; en az minShotsForHalves şut). Yorgunluk: isabet düşer, bırakış yavaşlar,
   *  açı ya da bırakış yüksekliği düşer. */
  halves?: { first: HalfStats; second: HalfStats; fatigue: FatigueSign[] };
  /** Form hataları (sıklık sırasıyla) ve formun ölçüldüğü şut sayısı. */
  form: { measured: number; errors: { id: string; count: number }[] };
  /** Iska nedenleri (bilinmiyor hariç, sıklık sırasıyla) ve ıska sayısı. */
  misses: { total: number; kinds: { kind: string; count: number }[] };
};

export type HalfStats = Tally & { angleDeg?: number; releaseMs?: number; releaseHeightM?: number };
type HalfRaw = { angle: number[]; ms: number[]; h: number[] };
export type FatigueSign = 'pct_drop' | 'slower_release' | 'lower_angle' | 'lower_release';

export type SessionConfig = {
  minShotsForHalves: number;
  /** Yorgunluk işaretleri: isabet düşüşü (yüzde puan), bırakış süresi artışı (ms), açı düşüşü (°), yükseklik (m); ayrıca
   *  fark, standart hatasının minZ katından büyük olmalı (şutlar arası doğal oynama yorgunluk sanılmasın). */
  pctDropPts: number;
  slowerReleaseMs: number;
  lowerAngleDeg: number;
  lowerReleaseM: number;
  minZ: number;
};

export const DEFAULT_SESSION: SessionConfig = { minShotsForHalves: 10, pctDropPts: 15, slowerReleaseMs: 100, lowerAngleDeg: 3, lowerReleaseM: 0.08, minZ: 2 };

const r1 = (x: number) => Math.round(x * 10) / 10;
const r2 = (x: number) => Math.round(x * 100) / 100;

function tally(evs: ShotEvent[]): Tally {
  const made = evs.filter((e) => e.made).length;
  return { shots: evs.length, made, pct: evs.length ? Math.round((100 * made) / evs.length) : 0 };
}

function spread(xs: number[], round: (x: number) => number): Spread | undefined {
  if (!xs.length) return undefined;
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  const sd = xs.length > 1 ? Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (xs.length - 1)) : 0;
  return { n: xs.length, mean: round(mean), sd: round(sd), min: round(Math.min(...xs)), max: round(Math.max(...xs)) };
}

function group<K extends string | number>(evs: ShotEvent[], key: (e: ShotEvent) => K | undefined | null): Map<K, ShotEvent[]> {
  const m = new Map<K, ShotEvent[]>();
  for (const e of evs) {
    const k = key(e);
    if (k === undefined || k === null) continue;
    m.set(k, [...(m.get(k) ?? []), e]);
  }
  return m;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : undefined);

function raw(evs: ShotEvent[]): HalfRaw {
  const rel = evs.map((e) => e.release).filter((r) => !!r);
  return {
    angle: rel.flatMap((r) => (r.angleDeg !== undefined ? [r.angleDeg] : [])),
    ms: rel.flatMap((r) => (r.releaseMs !== undefined ? [r.releaseMs] : [])),
    h: rel.flatMap((r) => (r.releaseHeightM !== undefined ? [r.releaseHeightM] : [])),
  };
}

/** (b − a) / standart hata (Welch); iki tarafta da ≥ 3 değer yoksa 0. */
function zDiff(a: number[], b: number[]): number {
  if (a.length < 3 || b.length < 3) return 0;
  const v = (x: number[]) => { const m = mean(x)!; return x.reduce((s, y) => s + (y - m) ** 2, 0) / (x.length - 1); };
  const se = Math.sqrt(v(a) / a.length + v(b) / b.length);
  return se > 0 ? (mean(b)! - mean(a)!) / se : 0;
}

function half(evs: ShotEvent[]): HalfStats {
  const x = raw(evs);
  const a = mean(x.angle), ms = mean(x.ms), h = mean(x.h);
  return {
    ...tally(evs),
    ...(a !== undefined ? { angleDeg: r1(a) } : {}),
    ...(ms !== undefined ? { releaseMs: Math.round(ms) } : {}),
    ...(h !== undefined ? { releaseHeightM: r2(h) } : {}),
  };
}

export function summarizeSession(events: ShotEvent[], cfg: SessionConfig = DEFAULT_SESSION): SessionSummary {
  const evs = [...events].sort((a, b) => a.t - b.t);
  const byType: SessionSummary['byType'] = {};
  for (const [k, v] of group(evs, (e) => e.shotType)) byType[k] = tally(v);
  const byPoints: SessionSummary['byPoints'] = {};
  for (const [k, v] of group(evs, (e) => e.points)) byPoints[k] = tally(v);
  const byPosition: Record<string, Tally> = {};
  for (const [k, v] of group(evs, (e) => e.position?.code)) byPosition[k] = tally(v);

  const rel = evs.map((e) => e.release).filter((r) => !!r);
  const pick = (f: (r: NonNullable<ShotEvent['release']>) => number | undefined) => rel.flatMap((r) => { const v = f(r); return v === undefined ? [] : [v]; });
  const release: SessionSummary['release'] = {};
  const put = <K extends keyof SessionSummary['release']>(k: K, s: Spread | undefined) => { if (s) release[k] = s; };
  put('angleDeg', spread(pick((r) => r.angleDeg), r1));
  put('releaseMs', spread(pick((r) => r.releaseMs), Math.round));
  put('releaseHeightM', spread(pick((r) => r.releaseHeightM), r2));
  put('entryAngleDeg', spread(pick((r) => r.entryAngleDeg), r1));
  put('peakHeightM', spread(pick((r) => r.peakHeightM), r2));

  let halves: SessionSummary['halves'];
  if (evs.length >= cfg.minShotsForHalves) {
    const mid = Math.floor(evs.length / 2);
    const [ea, eb] = [evs.slice(0, mid), evs.slice(mid)];
    const first = half(ea), second = half(eb);
    const [ra, rb] = [raw(ea), raw(eb)];
    const fatigue: FatigueSign[] = [];
    // İsabet: iki oran farkı (birleşik oranla standart hata)
    const p = (first.made + second.made) / (first.shots + second.shots);
    const seP = Math.sqrt(p * (1 - p) * (1 / first.shots + 1 / second.shots));
    if (first.pct - second.pct >= cfg.pctDropPts && seP > 0 && (first.made / first.shots - second.made / second.shots) / seP >= cfg.minZ) fatigue.push('pct_drop');
    if (first.releaseMs !== undefined && second.releaseMs !== undefined && second.releaseMs - first.releaseMs >= cfg.slowerReleaseMs && zDiff(ra.ms, rb.ms) >= cfg.minZ) fatigue.push('slower_release');
    if (first.angleDeg !== undefined && second.angleDeg !== undefined && first.angleDeg - second.angleDeg >= cfg.lowerAngleDeg && -zDiff(ra.angle, rb.angle) >= cfg.minZ) fatigue.push('lower_angle');
    if (first.releaseHeightM !== undefined && second.releaseHeightM !== undefined && first.releaseHeightM - second.releaseHeightM >= cfg.lowerReleaseM && -zDiff(ra.h, rb.h) >= cfg.minZ) fatigue.push('lower_release');
    halves = { first, second, fatigue };
  }

  const counts = (xs: string[]) => {
    const m = new Map<string, number>();
    for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
    return [...m].map(([k, n]) => ({ k, n })).sort((a, b) => b.n - a.n);
  };
  const formEvs = evs.filter((e) => e.form);
  const misses = evs.filter((e) => !e.made);
  return {
    ...tally(evs),
    byType, byPoints, byPosition, release,
    ...(halves ? { halves } : {}),
    form: { measured: formEvs.length, errors: counts(formEvs.flatMap((e) => e.form!.map((f) => f.id))).map(({ k, n }) => ({ id: k, count: n })) },
    misses: {
      total: misses.length,
      kinds: counts(misses.flatMap((e) => (e.miss && e.miss.kind !== 'unknown' ? [e.miss.kind] : []))).map(({ k, n }) => ({ kind: k, count: n })),
    },
  };
}
