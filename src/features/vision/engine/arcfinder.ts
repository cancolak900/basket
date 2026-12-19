// OTOMATİK KOPYA: hoopsight/engine/src/arcfinder.ts @ 927d7d4. Elle düzenlemeyin; tools/app/sync_engine.sh ile güncelleyin.
// Üçlük yayını zaman içinde arama (P8). Eskiden yay çember bulunduğu anda ~1 sn'lik karelerle bir kez aranıyordu:
// o an oyuncu çizginin üstünde durursa, kamera yeni yerleşiyorsa ya da çember kutusu o karede kötüyse yay bir daha
// hiç aranmıyordu. Burada bulunana kadar aralıklarla yeniden denenir; her denemede kareler daha seyrek alınır ki
// medyan uzun süre aynı yerde duran oyuncuyu da silsin. Bulununca arama durur (kamera sabit).
// Doğrulama: deneme sayısı arttıkça düz kenarlara (ufuk, çit dibi, boyalı alan kenarı) oturan sahte yay şansı da artar.
// Gerçek yay her denemede aynı yerde çıkar, sahteler tek bir denemede; bu yüzden yay `confirm` ardışık bağımsız
// denemede aynı elips bulununca kabul edilir.

import { conicDistance, detectThreeArc, sampleArc, type ArcDetectOptions, type ThreeArc } from './lines';

type Box = { x1: number; y1: number; x2: number; y2: number };

export type ArcFinderConfig = {
  /** Medyan için kare sayısı. */
  frames: number;
  /** İlk denemede kareler arası süre (ms). */
  sampleMs: number;
  /** Sonraki denemelerde kareler arası süre her denemede bu kadar artar, en çok `maxSampleMs`. */
  sampleStepMs: number;
  maxSampleMs: number;
  /** Başarısız denemeden sonra yeni denemeye başlamadan önce bekleme (ms). */
  retryMs: number;
  /** En çok deneme (0 = sınırsız). */
  maxTries: number;
  /** Kabul için aynı yayı bulan ardışık deneme sayısı. */
  confirm: number;
  /** Aynı yay: görülen noktaların öbür elipse medyan uzaklığı ≤ bu × çember genişliği (en az 3 px). */
  matchRim: number;
};

export const DEFAULT_ARC_FINDER: ArcFinderConfig = { frames: 9, sampleMs: 400, sampleStepMs: 400, maxSampleMs: 1600, retryMs: 3000, maxTries: 0, confirm: 2, matchRim: 0.3 };

export type ArcAttempt = { tMs: number; found: boolean; sampleMs: number; matched?: boolean };

/** Pikselin `n` kare üzerindeki medyanı (n küçük, tek sayı önerilir). */
export function medianFrame(frames: Uint8Array[]): Uint8Array {
  const n = frames.length;
  const len = frames[0]!.length;
  const out = new Uint8Array(len);
  const tmp = new Uint8Array(n);
  for (let i = 0; i < len; i++) {
    for (let k = 0; k < n; k++) {
      // eklemeli sıralama (n ≤ ~15)
      const v = frames[k]![i]!;
      let j = k - 1;
      while (j >= 0 && tmp[j]! > v) { tmp[j + 1] = tmp[j]!; j--; }
      tmp[j + 1] = v;
    }
    out[i] = tmp[n >> 1]!;
  }
  return out;
}

export class ArcFinder {
  readonly cfg: ArcFinderConfig;
  private frames: Uint8Array[] = [];
  private lastSample = -Infinity;
  private nextTry = -Infinity;
  private _arc: ThreeArc | null = null;
  private _median: Uint8Array | null = null;
  private _rim: Box | null = null;
  private cand: ThreeArc | null = null;
  private candHits = 0;
  readonly attempts: ArcAttempt[] = [];

  readonly width: number;
  readonly height: number;
  readonly detectOpts: ArcDetectOptions;

  constructor(width: number, height: number, cfg: Partial<ArcFinderConfig> = {}, detectOpts: ArcDetectOptions = {}) {
    this.width = width;
    this.height = height;
    this.detectOpts = detectOpts;
    this.cfg = { ...DEFAULT_ARC_FINDER, ...cfg };
  }

  /** Bulunan yay (küçük kare ölçeğinde) ya da null. */
  get arc(): ThreeArc | null { return this._arc; }
  /** Yayın bulunduğu medyan kare (saha yönü aramak için) ve o anki çember. */
  get median(): Uint8Array | null { return this._median; }
  get rim(): Box | null { return this._rim; }
  /** Arama sürüyor mu (yeni kare istiyor mu). */
  get searching(): boolean {
    return !this._arc && (this.cfg.maxTries <= 0 || this.attempts.length < this.cfg.maxTries);
  }

  private spacing(): number {
    const c = this.cfg;
    return Math.min(c.maxSampleMs, c.sampleMs + c.sampleStepMs * this.attempts.length);
  }

  /** Kare almak gerekiyor mu (kopyalama maliyetinden kaçınmak için push'tan önce sorulabilir). */
  wants(tMs: number): boolean {
    return this.searching && tMs >= this.nextTry && tMs - this.lastSample >= this.spacing();
  }

  /**
   * Küçük kare (RGB, width × height) ve aynı ölçekte çember. Yay bu çağrıda bulunursa onu döndürür, yoksa null.
   * `rgb` saklanır: çağıran her kare için yeni bir dizi vermeli.
   */
  push(rgb: Uint8Array, tMs: number, rim: Box | null): ThreeArc | null {
    if (!this.wants(tMs)) return null;
    this.lastSample = tMs;
    this.frames.push(rgb);
    if (this.frames.length < this.cfg.frames) return null;
    const sampleMs = this.spacing();
    const med = medianFrame(this.frames);
    this.frames = [];
    const arc = rim ? detectThreeArc(med, this.width, this.height, rim, this.detectOpts) : null;
    const matched = !!arc && !!rim && !!this.cand && this.same(this.cand, arc, rim.x2 - rim.x1);
    this.attempts.push({ tMs, found: !!arc, sampleMs, matched });
    if (!arc) {
      this.cand = null;
      this.candHits = 0;
      this.nextTry = tMs + this.cfg.retryMs;
      return null;
    }
    this.candHits = matched ? this.candHits + 1 : 1;
    this.cand = arc;
    if (this.candHits < this.cfg.confirm) return null; // doğrulama denemesi hemen başlar
    this._arc = arc;
    this._median = med;
    this._rim = rim;
    return arc;
  }

  /** Aynı yay: ikisinin görülen kısımları birbirinin elipsine yakın (yassı elipste merkez/eksen kararsız, çizgi değil). */
  private same(a: ThreeArc, b: ThreeArc, rimW: number): boolean {
    if (!!a.dark !== !!b.dark) return false;
    const tol = Math.max(3, this.cfg.matchRim * rimW);
    const near = (p: ThreeArc, q: ThreeArc) => {
      const d = sampleArc(p, 120).map((v) => conicDistance(q.conic, v)).sort((x, y) => x - y);
      return d.length > 0 && d[d.length >> 1]! <= tol;
    };
    return near(a, b) && near(b, a);
  }

  /** Kamera ya da çember değişti: aramayı baştan başlat. */
  reset(): void {
    this.frames = [];
    this.lastSample = -Infinity;
    this.nextTry = -Infinity;
    this._arc = null;
    this._median = null;
    this._rim = null;
    this.cand = null;
    this.candHits = 0;
    this.attempts.length = 0;
  }
}
