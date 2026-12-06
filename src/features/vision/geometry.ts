export type Box = { x1: number; y1: number; x2: number; y2: number };

/** Normalize (0–1) kare kutusunu, `cover` ile gösterilen önizlemede ekran pikseline çevirir. */
export function frameToScreen(b: Box, frameAspect: number, viewW: number, viewH: number): Box {
  // cover: kısa kenar doldurulur, uzun kenar ortadan kırpılır
  const viewAspect = viewW / viewH;
  let w = viewW;
  let h = viewH;
  if (frameAspect > viewAspect) w = viewH * frameAspect;
  else h = viewW / frameAspect;
  const ox = (viewW - w) / 2;
  const oy = (viewH - h) / 2;
  return { x1: ox + b.x1 * w, y1: oy + b.y1 * h, x2: ox + b.x2 * w, y2: oy + b.y2 * h };
}

/** Ekrandaki noktayı normalize kare koordinatına çevirir (frameToScreen'in tersi). */
export function screenToFrame(x: number, y: number, frameAspect: number, viewW: number, viewH: number) {
  const viewAspect = viewW / viewH;
  let w = viewW;
  let h = viewH;
  if (frameAspect > viewAspect) w = viewH * frameAspect;
  else h = viewW / frameAspect;
  return { x: (x - (viewW - w) / 2) / w, y: (y - (viewH - h) / 2) / h };
}
