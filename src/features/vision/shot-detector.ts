// Basit basket/ıska kararı (docs/06 §6, 1. katman — sadeleştirilmiş).
// Koordinatlar normalize (0–1), "dik" kare uzayında; y aşağı doğru artar.
// Sıra: top çemberin üstünde görülür → çember düzlemini çemberin içinden geçer → çemberin altında görülür = basket.
// Üstte görülüp bu sıra tamamlanmazsa (zaman aşımı, yanından geçti) = ıska.

export type Box = { x1: number; y1: number; x2: number; y2: number };
export type BallObs = { x: number; y: number; t: number }; // t: ms
export type ShotOutcome = { made: boolean; t: number; reason: 'through' | 'outside' | 'timeout' };

type Phase = 'idle' | 'above' | 'through';

const WINDOW_MS = 1800; // üstte görüldükten sonra karar süresi
const ABOVE_BAND = 5; // çember genişliğinin kaç katı yukarısı "üstünde" sayılır
const SIDE_BAND = 1.5; // çember genişliğinin kaç katı yanı hâlâ ilgili bölge
const INNER_PAD = 0.1; // çember iç kenarından güvenlik payı (genişliğin oranı)

export class ShotDetector {
  private phase: Phase = 'idle';
  private since = 0;
  private prev: BallObs | null = null;

  private rim: Box;

  constructor(rim: Box) {
    this.rim = rim;
  }

  setRim(rim: Box) {
    this.rim = rim;
    this.reset();
  }

  reset() {
    this.phase = 'idle';
    this.prev = null;
  }

  get state() {
    return this.phase;
  }

  /** Top görülmeyen karelerde de çağrılır (ball = null) ki zaman aşımı işlesin. */
  update(ball: BallObs | null, now: number): ShotOutcome | null {
    const r = this.rim;
    const w = r.x2 - r.x1;
    const h = Math.max(r.y2 - r.y1, w * 0.15);
    const rimY = (r.y1 + r.y2) / 2;

    if (this.phase !== 'idle' && now - this.since > WINDOW_MS) {
      const out: ShotOutcome = { made: false, t: now, reason: 'timeout' };
      this.reset();
      return out;
    }
    if (!ball) return null;

    const near = ball.x > r.x1 - w * SIDE_BAND && ball.x < r.x2 + w * SIDE_BAND;
    let result: ShotOutcome | null = null;

    if (this.phase === 'idle') {
      if (near && ball.y < r.y1 && ball.y > r.y1 - w * ABOVE_BAND) {
        this.phase = 'above';
        this.since = now;
      }
    } else if (this.phase === 'above') {
      const p = this.prev;
      if (p && p.y < rimY && ball.y >= rimY) {
        // Çember düzlemini geçtiği x: iki gözlem arasında doğrusal ara değer
        const k = (rimY - p.y) / (ball.y - p.y || 1);
        const xc = p.x + (ball.x - p.x) * k;
        const inside = xc > r.x1 + w * INNER_PAD && xc < r.x2 - w * INNER_PAD;
        if (inside) {
          this.phase = 'through';
          this.since = now;
        } else {
          result = { made: false, t: now, reason: 'outside' };
          this.reset();
        }
      } else if (ball.y > r.y2 + h && !near) {
        result = { made: false, t: now, reason: 'outside' };
        this.reset();
      }
    } else if (this.phase === 'through') {
      if (ball.y > r.y2) {
        result = { made: true, t: now, reason: 'through' };
        this.reset();
      } else if (ball.y < r.y1 - h) {
        // Çemberden sekip geri çıktı: yeniden "üstte" say
        this.phase = 'above';
        this.since = now;
      }
    }

    if (this.phase !== 'idle') this.prev = ball;
    return result;
  }
}
