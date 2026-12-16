import { Asset } from 'expo-asset';
import { useEffect, useState } from 'react';
import { loadModel, tensor, useModel, wrapAsync, type Model, type Tensor } from 'react-native-executorch';
import type { Frame } from 'react-native-vision-camera';

import type { Detection, Pose } from './engine';
import { POSE } from './model-table';

// Oyuncu pozu (hoopsight tools/pose: RTMPose-t, OpenMMLab, Apache-2.0; body7 ağırlıkları — yayından önce veri
// lisansı kontrolü gerek). Girdi 1x3x256x192 float 0–255 RGB (normalize modelin içinde); çıktı xy (1,17,2) kırpıntı
// pikseli + güven (1,17). Kırpıntı: kutu merkezli, 3:4'e genişletilmiş, 1,25 dolgu (rtmpose.py crop_affine ile aynı).
// Girdi ham YUV kareden doğrudan örneklenir (en yakın piksel); tam kare 640x360'tan değil, uzak oyuncu da net olsun.

export const POSE_W = 192;
export const POSE_H = 256;
const PADDING = 1.25;
const NK = 17;

export type PoseRunner = { model: Model; input: Tensor; xy: Tensor; conf: Tensor; dispose: () => void };

async function createPose(path: string): Promise<PoseRunner> {
  const model = await wrapAsync(loadModel)(path);
  const input = tensor('float32', [1, 3, POSE_H, POSE_W]);
  const xy = tensor('float32', [1, NK, 2]);
  const conf = tensor('float32', [1, NK]);
  return {
    model, input, xy, conf,
    dispose: () => {
      input.dispose();
      xy.dispose();
      conf.dispose();
      model.dispose();
    },
  };
}

async function localPath(asset: number): Promise<string> {
  const a = await Asset.fromModule(asset).downloadAsync();
  return decodeURIComponent((a.localUri ?? a.uri).replace(/^file:\/\//, ''));
}

/** Gömülü poz modeli; hazır olana kadar undefined. */
export function usePoseModel(): { pose?: PoseRunner; error?: Error } {
  const [path, setPath] = useState<string | undefined>();
  useEffect(() => {
    let alive = true;
    localPath(POSE.asset).then((p) => alive && setPath(p)).catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  const { model, error } = useModel(createPose, path);
  return { pose: model, error };
}

/** Kutu -> kırpıntı ölçeği ve sol üst köşesi (kırpıntı = s · (görüntü − o)). */
export function poseAffine(b: { x1: number; y1: number; x2: number; y2: number }): { s: number; ox: number; oy: number } {
  'worklet';
  const cx = (b.x1 + b.x2) / 2;
  const cy = (b.y1 + b.y2) / 2;
  let w = (b.x2 - b.x1) * PADDING;
  let h = (b.y2 - b.y1) * PADDING;
  const ar = POSE_W / POSE_H;
  if (w > h * ar) h = w / ar;
  else w = h * ar;
  return { s: POSE_W / w, ox: cx - w / 2, oy: cy - h / 2 };
}

/**
 * Ham YUV kareden poz girdisini (CHW, 0–255 RGB) doldurur. `out` POSE_H*POSE_W*3 uzunluğunda (yeniden kullanılır).
 * Kare dışı pikseller 0 (mmpose warpAffine ile aynı).
 */
export function fillPoseInput(frame: Frame, a: { s: number; ox: number; oy: number }, out: Float32Array, vuOrder: boolean): boolean {
  'worklet';
  if (!frame.isPlanar) return false;
  const planes = frame.getPlanes();
  if (planes.length < 2) return false;
  const yP = planes[0]!;
  const W = yP.width;
  const H = yP.height;
  const Y = new Uint8Array(yP.getPixelBuffer());
  const yStride = yP.bytesPerRow;
  const video = String(frame.pixelFormat).includes('video');
  const ys = video ? 1.164 : 1;
  const yo = video ? 16 : 0;
  let U: Uint8Array;
  let V: Uint8Array;
  let uvStride: number;
  let step: number;
  let uOff = 0;
  let vOff = 0;
  if (planes.length === 2) {
    const uv = planes[1]!;
    U = new Uint8Array(uv.getPixelBuffer());
    V = U;
    uvStride = uv.bytesPerRow;
    step = 2;
    uOff = vuOrder ? 1 : 0;
    vOff = vuOrder ? 0 : 1;
  } else {
    const pu = planes[1]!;
    const pv = planes[2]!;
    U = new Uint8Array(pu.getPixelBuffer());
    V = new Uint8Array(pv.getPixelBuffer());
    uvStride = pu.bytesPerRow;
    step = Math.max(1, Math.round(uvStride / pu.width) >= 2 && pu.width * 2 <= uvStride ? 2 : 1);
  }
  const plane = POSE_W * POSE_H;
  const inv = 1 / a.s;
  for (let i = 0; i < POSE_H; i++) {
    const sy = Math.floor(a.oy + (i + 0.5) * inv);
    for (let j = 0; j < POSE_W; j++) {
      const o = i * POSE_W + j;
      const sx = Math.floor(a.ox + (j + 0.5) * inv);
      if (sx < 0 || sy < 0 || sx >= W || sy >= H) {
        out[o] = 0;
        out[plane + o] = 0;
        out[2 * plane + o] = 0;
        continue;
      }
      const yv = (Y[sy * yStride + sx]! - yo) * ys;
      const ci = (sy >> 1) * uvStride + (sx >> 1) * step;
      const u = U[ci + uOff]! - 128;
      const v = V[ci + vOff]! - 128;
      const r = yv + 1.596 * v;
      const g = yv - 0.392 * u - 0.813 * v;
      const bl = yv + 2.017 * u;
      out[o] = r < 0 ? 0 : r > 255 ? 255 : r;
      out[plane + o] = g < 0 ? 0 : g > 255 ? 255 : g;
      out[2 * plane + o] = bl < 0 ? 0 : bl > 255 ? 255 : bl;
    }
  }
  return true;
}

/** Topa en yakın oyuncu (top yoksa en güvenli). Ball AI gibi yalnız şutörün pozu çıkarılır. */
export function pickShooter(dets: Detection[], minScore: number): Detection | undefined {
  'worklet';
  let ball: Detection | undefined;
  let best: Detection | undefined;
  for (const d of dets) {
    if (d.cls === 'ball' && (!ball || d.score > ball.score)) ball = d;
  }
  let bestD = Infinity;
  for (const d of dets) {
    if (d.cls !== 'player' || d.score < minScore) continue;
    if (ball) {
      const bx = (ball.x1 + ball.x2) / 2;
      const by = (ball.y1 + ball.y2) / 2;
      const dx = Math.max(0, d.x1 - bx, bx - d.x2);
      const dy = Math.max(0, d.y1 - by, by - d.y2);
      const dd = dx * dx + dy * dy;
      if (dd < bestD) {
        bestD = dd;
        best = d;
      }
    } else if (!best || d.score > best.score) best = d;
  }
  return best;
}

/** Pozun güvenli eklemlerinden oyuncu kutusu (tam kareler arasında şutörü izlemek için); baş için üstte pay. */
export function boxFromPose(p: Pose, minConf: number): Detection | null {
  'worklet';
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity, n = 0;
  for (const [x, y, c] of p.kps) {
    if (c < minConf) continue;
    n++;
    if (x < x1) x1 = x;
    if (x > x2) x2 = x;
    if (y < y1) y1 = y;
    if (y > y2) y2 = y;
  }
  if (n < 6) return null;
  const w = x2 - x1, h = y2 - y1;
  return { cls: 'player', score: 1, x1: x1 - 0.15 * w, y1: y1 - 0.12 * h, x2: x2 + 0.15 * w, y2: y2 + 0.05 * h };
}

/** Top oyuncu kutusunda (yanlarda ve üstte kutu genişliğinin %30'u kadar pay) mı: şut hazırlığı. */
export function ballNearBox(dets: Detection[], box: Detection): boolean {
  'worklet';
  const m = 0.3 * (box.x2 - box.x1);
  for (const d of dets) {
    if (d.cls !== 'ball') continue;
    const x = (d.x1 + d.x2) / 2, y = (d.y1 + d.y2) / 2;
    if (x > box.x1 - m && x < box.x2 + m && y > box.y1 - m && y < box.y2) return true;
  }
  return false;
}

/** Kamera iş parçacığında tek oyuncunun pozu (görüntü pikseli). */
export function runPose(
  frame: Frame, r: PoseRunner, box: Detection, buf: Float32Array, xyBuf: Float32Array, cBuf: Float32Array, vuOrder: boolean,
): Pose | null {
  'worklet';
  const a = poseAffine(box);
  if (!fillPoseInput(frame, a, buf, vuOrder)) return null;
  r.input.setData(buf);
  r.model.execute('forward', [r.input], [r.xy, r.conf]);
  r.xy.getData(xyBuf);
  r.conf.getData(cBuf);
  const kps: [number, number, number][] = [];
  for (let k = 0; k < NK; k++) kps.push([xyBuf[2 * k]! / a.s + a.ox, xyBuf[2 * k + 1]! / a.s + a.oy, cBuf[k]!]);
  return { box: { x1: box.x1, y1: box.y1, x2: box.x2, y2: box.y2 }, kps };
}
