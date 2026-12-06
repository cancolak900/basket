/* eslint-disable @typescript-eslint/array-type -- hoopsight kod stili */
// OTOMATİK KOPYA: hoopsight/engine/src/roi.ts @ f0f0cfb. Elle düzenlemeyin; tools/app/sync_engine.sh ile güncelleyin.
// P1/P2: kırpıntı (ROI) planlama. Uzak top tam karede ~6 px'e düşer (1080p -> 384);
// çember ve tahmini top yeri çevresinden native çözünürlükte kare kırpıntı alınır (top ~33 px kalır).
// Uygulama: planCrops() -> her kırpıntıyı modele ver -> cropToFrame() -> mergeDetections().

import type { Detection, Vec2 } from './types';

export type Box = { x1: number; y1: number; x2: number; y2: number };
/** Kare kırpıntı, görüntü pikseli. size > modelInput ise kırpıntı küçültülerek verilir. */
export type Crop = { x: number; y: number; size: number; reason: 'rim' | 'ball' };

export type RoiConfig = {
  /** Model girdisi (kare, piksel). */
  modelInput: number;
  /** Native kırpıntı kenarı (piksel). modelInput'a eşitse ölçek 1. */
  cropSize: number;
  /** Çember kırpıntısı, çember merkezinin bu oran kadar yukarısına ortalanır (yaklaşan top görünsün). */
  rimOffsetUp: number;
  /** Top tahmini belirsizliği (sigma px) bu katsayıyla kırpıntıyı büyütür. */
  ballSigmaScale: number;
  maxCropSize: number;
  /** Top tahmini çember kırpıntısının bu kadar içindeyse ayrı top kırpıntısı açılmaz. */
  ballInsideMarginPx: number;
  mergeIou: number;
  /** Kırpıntı kenarına değen (kesik) kutular, başka kaynak varsa düşürülür. */
  borderPx: number;
};

function clampCrop(cx: number, cy: number, size: number, w: number, h: number): { x: number; y: number; size: number } {
  const s = Math.min(size, w, h);
  const x = Math.min(Math.max(cx - s / 2, 0), w - s);
  const y = Math.min(Math.max(cy - s / 2, 0), h - s);
  return { x: Math.round(x), y: Math.round(y), size: Math.round(s) };
}

export function planCrops(
  frame: { width: number; height: number },
  rim: Box | undefined,
  ball: { center: Vec2; sigmaPx: number } | undefined,
  cfg: RoiConfig,
): Crop[] {
  const crops: Crop[] = [];
  if (rim) {
    const cx = (rim.x1 + rim.x2) / 2;
    const cy = (rim.y1 + rim.y2) / 2 - cfg.rimOffsetUp * cfg.cropSize;
    crops.push({ ...clampCrop(cx, cy, cfg.cropSize, frame.width, frame.height), reason: 'rim' });
  }
  if (ball) {
    const r = crops[0];
    const m = cfg.ballInsideMarginPx;
    const inside = r && ball.center.x > r.x + m && ball.center.x < r.x + r.size - m && ball.center.y > r.y + m && ball.center.y < r.y + r.size - m;
    if (!inside) {
      const size = Math.min(cfg.maxCropSize, Math.max(cfg.cropSize, cfg.ballSigmaScale * ball.sigmaPx));
      crops.push({ ...clampCrop(ball.center.x, ball.center.y, size, frame.width, frame.height), reason: 'ball' });
    }
  }
  return crops;
}

/** Kırpıntıdaki (model girdisi pikseli) tespiti görüntü pikseline taşır. Kesik kutu bilgisini döndürür. */
export function cropToFrame(d: Detection, crop: Crop, cfg: RoiConfig): Detection & { truncated: boolean } {
  const s = crop.size / cfg.modelInput;
  const b = cfg.borderPx;
  const truncated = d.x1 <= b || d.y1 <= b || d.x2 >= cfg.modelInput - b || d.y2 >= cfg.modelInput - b;
  return { ...d, x1: crop.x + d.x1 * s, y1: crop.y + d.y1 * s, x2: crop.x + d.x2 * s, y2: crop.y + d.y2 * s, truncated };
}

export function iou(a: Box, b: Box): number {
  const iw = Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1));
  const ih = Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1));
  const inter = iw * ih;
  const u = (a.x2 - a.x1) * (a.y2 - a.y1) + (b.x2 - b.x1) * (b.y2 - b.y1) - inter;
  return u > 0 ? inter / u : 0;
}

/** Tam kare + kırpıntı tespitlerini sınıf bazında birleştirir (NMS). Kesik kutular cezalandırılır. */
export function mergeDetections(dets: Array<Detection & { truncated?: boolean }>, cfg: RoiConfig): Detection[] {
  const sorted = dets
    .map((d) => ({ d, key: d.score * (d.truncated ? 0.5 : 1) }))
    .sort((p, q) => q.key - p.key);
  const kept: Detection[] = [];
  for (const { d } of sorted) {
    if (kept.some((k) => k.cls === d.cls && iou(k, d) > cfg.mergeIou)) continue;
    const { truncated: _t, ...clean } = d;
    kept.push(clean);
  }
  return kept;
}

/** Hız bütçesi (§2): tam kare boştayken ~5 Hz; şut penceresinde kırpıntılar her karede. */
export class InferenceScheduler {
  private lastFull = -Infinity;
  private fullHz: number;
  constructor(fullHz: number) { this.fullHz = fullHz; }
  /** Boşta / şut penceresi geçişinde sıklığı değiştir (ör. fullFrameHzIdle -> fullFrameHzShot). */
  setHz(fullHz: number): void { this.fullHz = fullHz; }
  /** Bu karede tam kare modeli çalışsın mı? */
  runFull(t: number): boolean {
    if (t - this.lastFull >= 1000 / this.fullHz - 1) { this.lastFull = t; return true; }
    return false;
  }
}
