/* eslint-disable @typescript-eslint/array-type -- hoopsight kod stili */
// OTOMATİK KOPYA: hoopsight/engine/src/stats.ts @ f0f0cfb. Elle düzenlemeyin; tools/app/sync_engine.sh ile güncelleyin.
// Brief §6: Clopper-Pearson ve saha bazlı küme bootstrap. Bağımlılıksız.

function lgamma(x: number): number {
  // Lanczos (g=7, n=9)
  const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
    -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lgamma(1 - x);
  x -= 1;
  let a = c[0]!;
  const t = x + 7.5;
  for (let i = 1; i < 9; i++) a += c[i]! / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

function betacf(a: number, b: number, x: number): number {
  const EPS = 1e-14, FPMIN = 1e-300;
  let c = 1, d = 1 - ((a + b) * x) / (a + 1);
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 300; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((a + m2 - 1) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d; h *= d * c;
    aa = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + m2 + 1));
    d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

/** Düzenlenmiş eksik beta I_x(a, b). */
export function betaInc(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? (bt * betacf(a, b, x)) / a : 1 - (bt * betacf(b, a, 1 - x)) / b;
}

function betaInv(p: number, a: number, b: number): number {
  let lo = 0, hi = 1;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (betaInc(mid, a, b) < p) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Tek taraflı Clopper-Pearson sınırları, güven = 1 - alpha (varsayılan %95). */
export function clopperPearson(k: number, n: number, alpha = 0.05): { lower: number; upper: number } {
  if (n === 0) return { lower: 0, upper: 1 };
  return {
    lower: k === 0 ? 0 : betaInv(alpha, k, n - k + 1),
    upper: k === n ? 1 : betaInv(1 - alpha, k + 1, n - k),
  };
}

function mulberry32(seed: number): () => number {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Küme (saha) bazlı bootstrap, tek taraflı yüzdelik sınırlar. items: {cluster, ok}. */
export function clusterBootstrap(
  items: Array<{ cluster: string; ok: boolean }>, alpha = 0.05, iters = 2000, seed = 1,
): { lower: number; upper: number } {
  const byCluster = new Map<string, { k: number; n: number }>();
  for (const it of items) {
    const c = byCluster.get(it.cluster) ?? { k: 0, n: 0 };
    c.n++; if (it.ok) c.k++;
    byCluster.set(it.cluster, c);
  }
  const clusters = [...byCluster.values()];
  if (clusters.length === 0) return { lower: 0, upper: 1 };
  const rnd = mulberry32(seed);
  const stats: number[] = [];
  for (let i = 0; i < iters; i++) {
    let k = 0, n = 0;
    for (let j = 0; j < clusters.length; j++) {
      const c = clusters[Math.floor(rnd() * clusters.length)]!;
      k += c.k; n += c.n;
    }
    stats.push(n ? k / n : 0);
  }
  stats.sort((a, b) => a - b);
  const q = (p: number) => stats[Math.min(stats.length - 1, Math.max(0, Math.floor(p * stats.length)))]!;
  return { lower: q(alpha), upper: q(1 - alpha) };
}

/** §6: iki yöntemden kötü olanı. */
export function conservativeBounds(items: Array<{ cluster: string; ok: boolean }>, alpha = 0.05) {
  const k = items.filter((i) => i.ok).length;
  const cp = clopperPearson(k, items.length, alpha);
  const bs = clusterBootstrap(items, alpha);
  return { k, n: items.length, rate: items.length ? k / items.length : 0, lower: Math.min(cp.lower, bs.lower), upper: Math.max(cp.upper, bs.upper) };
}
