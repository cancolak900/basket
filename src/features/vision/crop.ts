import type { Frame } from 'react-native-vision-camera';

// Pota kırpıntısı: kameranın ham YUV düzlemlerinden NATIVE çözünürlükte kare bölge alır ve RGB'ye çevirir.
// Neden: uzak top 1080p'de ~33 px; tam kare küçültülünce ~6 px'e iner ve kaybolur (hoopsight brief P1/P2).
// GPU küçültücü (vision-camera-resizer) keyfi bölge kırpamadığı için bu iş kamera iş parçacığında yapılır.
//
// Düzlem düzeni: 2 düzlem = Y + iç içe UV (NV12/NV21), 3 düzlem = Y + U + V. Renk aralığı pixelFormat'tan
// ('video' -> sınırlı aralık 16–235). BT.601. Ölçüm: dev/vision ekranında 'kırpma ms'.

export type CropRect = { x: number; y: number; size: number };

/**
 * `out` en az size*size*3 bayt olmalı (yeniden kullanılır, her karede ayırma yok).
 * Başarısızsa (düzlemsiz kare, geçersiz bölge) false döner.
 */
export function cropYuvToRgb(frame: Frame, r: CropRect, out: Uint8Array, vuOrder: boolean): boolean {
  'worklet';
  if (!frame.isPlanar) return false;
  const planes = frame.getPlanes();
  if (planes.length < 2) return false;
  const yP = planes[0]!;
  const W = yP.width;
  const H = yP.height;
  const x0 = Math.max(0, Math.min(W - r.size, Math.round(r.x))) & ~1;
  const y0 = Math.max(0, Math.min(H - r.size, Math.round(r.y))) & ~1;
  const n = r.size;
  if (n <= 0 || n > W || n > H) return false;

  const Y = new Uint8Array(yP.getPixelBuffer());
  const yStride = yP.bytesPerRow;
  const video = String(frame.pixelFormat).includes('video');
  const ys = video ? 1.164 : 1;
  const yo = video ? 16 : 0;

  let U: Uint8Array;
  let V: Uint8Array;
  let uvStride: number;
  let step: number;
  let uOff: number;
  let vOff: number;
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
    // Android YUV_420_888: U/V satırı genişliğin iki katı baytsa piksel adımı 2 (iç içe bellek)
    step = Math.max(1, Math.round(uvStride / pu.width) >= 2 && pu.width * 2 <= uvStride ? 2 : 1);
    uOff = 0;
    vOff = 0;
  }

  let o = 0;
  for (let j = 0; j < n; j++) {
    const yRow = (y0 + j) * yStride + x0;
    const cRow = ((y0 + j) >> 1) * uvStride;
    for (let i = 0; i < n; i++) {
      const c = cRow + ((x0 + i) >> 1) * step;
      const yy = (Y[yRow + i]! - yo) * ys;
      const u = U[c + uOff]! - 128;
      const v = V[c + vOff]! - 128;
      let rr = yy + 1.402 * v;
      let gg = yy - 0.344136 * u - 0.714136 * v;
      let bb = yy + 1.772 * u;
      out[o++] = rr < 0 ? 0 : rr > 255 ? 255 : rr;
      out[o++] = gg < 0 ? 0 : gg > 255 ? 255 : gg;
      out[o++] = bb < 0 ? 0 : bb > 255 ? 255 : bb;
    }
  }
  return true;
}
