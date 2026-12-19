// OTOMATİK KOPYA: hoopsight/engine/src/miss.ts @ 927d7d4. Elle düzenlemeyin; tools/app/sync_engine.sh ile güncelleyin.
// Iskanın nedeni (yol haritası Aşama 1): top izi ve çember kutusundan kural tabanlı.
// Kamera arkada: sağ/sol görüntüde doğrudan görülür; kısa/uzun derinlik ister (top boyutu / çember boyutu oranı),
// bu yüzden güveni düşüktür ve emin olunamazsa 'unknown' döner.

import type { TrailPoint } from './balltrack';
import type { Box } from './roi';

export type MissKind = 'airball' | 'left' | 'right' | 'rim_out' | 'short' | 'long' | 'unknown';

export type MissConfig = {
  /** Halka hizasında (±ringBandRim) top merkezi çember merkezine bu kadar (çember genişliği) yaklaşmadıysa hava topu. */
  airballRim: number;
  ringBandRim: number;
  /** Halka hizasından geçerken yanal fark bundan büyükse sağ/sol (çember genişliği; çember yarı genişliği 0,5). */
  sideRim: number;
  /** Çemberin yakınında (yatay sekmeRim içinde) inişten sonra bu kadar (top genişliği) yükselme: çembere çarpıp döndü. */
  bounceBall: number;
  bounceRim: number;
  /** Halka hizasında merkeze bu kadar (çember genişliği) yaklaştıysa çembere değmiş sayılır. */
  touchRim: number;
  /** Top/çember genişlik oranı beklenenin (0,24/0,46) bu katından büyükse kısa, 1/katından küçükse uzun. */
  depthRatio: number;
  ballDiamM: number;
  rimDiamM: number;
};

export const DEFAULT_MISS: MissConfig = {
  airballRim: 1.0, ringBandRim: 0.6, sideRim: 0.55, bounceBall: 0.3, bounceRim: 1.5, touchRim: 0.4, depthRatio: 1.15,
  ballDiamM: 0.24, rimDiamM: 0.46,
};

export type MissInfo = {
  kind: MissKind;
  conf: number;
  /** Halka hizasında yanal fark (çember genişliği; + sağ). */
  dx?: number;
  /** En yakın geçiş (çember genişliği). */
  nearest?: number;
  /** Top/çember genişlik oranı / beklenen (>1: top kameraya yakın → kısa). */
  depth?: number;
  /** Çemberin yanında sekme görüldü mü. */
  bounce?: boolean;
};

/**
 * @param trail şutun izi (bırakıştan sonuca; filled = parabolle doldurulmuş)
 * @param rim çember kutusu (file dahil; halka kutunun üstünde)
 */
export function classifyMiss(trail: TrailPoint[], rim: Box, cfg: MissConfig = DEFAULT_MISS): MissInfo {
  const w = rim.x2 - rim.x1;
  const cx = (rim.x1 + rim.x2) / 2;
  const ringY = rim.y1 + 0.1 * w;
  const r2 = (x: number) => Math.round(x * 100) / 100;
  const pts = trail.slice().sort((a, b) => a.t - b.t);
  if (pts.length < 4 || !(w > 0)) return { kind: 'unknown', conf: 0 };

  // Tepe ve iniş
  let apex = 0;
  for (let i = 1; i < pts.length; i++) if (pts[i]!.y < pts[apex]!.y) apex = i;
  const down = pts.slice(apex);

  // En yakın geçiş: halka hizası bandındaki noktaların çember merkezine yatay uzaklığı
  let nearest = Infinity;
  for (const p of down) if (Math.abs(p.y - ringY) <= cfg.ringBandRim * w) nearest = Math.min(nearest, Math.abs(p.x - cx) / w);

  // Sekme: çemberin yanında inerken en alçak noktadan yeniden yükselme; çarpma anı = sekmeden önceki en alçak nokta
  let bounceAt = -1;
  let lowI = -1;
  for (let i = 0; i < down.length; i++) {
    const p = down[i]!;
    const nearX = Math.abs(p.x - cx) <= cfg.bounceRim * w;
    const nearY = p.y >= ringY - cfg.bounceRim * w && p.y <= rim.y2 + 0.5 * w;
    if (!nearX || !nearY) continue;
    if (lowI < 0 || p.y > down[lowI]!.y) lowI = i;
    else if (!p.filled && down[lowI]!.y - p.y > cfg.bounceBall * Math.max(1, p.w)) { bounceAt = lowI; break; }
  }
  const bounce = bounceAt >= 0;

  // Halkaya varış: sekmeden önce halka hizasını aşağı geçiş (yoksa çarpma noktası); x ve top genişliği
  const until = bounce ? bounceAt : down.length - 1;
  const ballW = (ps: TrailPoint[]) => {
    const ws = ps.filter((p) => !p.filled && p.w > 0).map((p) => p.w);
    return ws.length ? ws.reduce((a, v) => a + v, 0) / ws.length : 0;
  };
  let cross: { x: number; w: number } | undefined;
  for (let i = 1; i <= until; i++) {
    const a = down[i - 1]!, b = down[i]!;
    if (a.y < ringY && b.y >= ringY) {
      const k = (ringY - a.y) / Math.max(1e-6, b.y - a.y);
      cross = { x: a.x + k * (b.x - a.x), w: ballW([a, b]) };
      break;
    }
  }
  if (!cross && bounce) cross = { x: down[bounceAt]!.x, w: ballW(down.slice(Math.max(0, bounceAt - 1), bounceAt + 1)) };

  const out: MissInfo = { kind: 'unknown', conf: 0.3, bounce };
  if (Number.isFinite(nearest)) out.nearest = r2(nearest);
  if (cross) out.dx = r2((cross.x - cx) / w);

  const passedBelow = down.some((p) => p.y > ringY);
  // Halka hizasından aşağı geçti, çembere hiç yaklaşmadı ve çarpmadı
  if (!bounce && passedBelow && nearest > cfg.airballRim) return { ...out, kind: 'airball', conf: 0.8 };
  if (cross && cross.w > 0) out.depth = r2(cross.w / ((cfg.ballDiamM / cfg.rimDiamM) * w));
  // Çarptı: çemberden döndü (dx varıştaki yanı söyler: çemberin sağından/solundan)
  if (bounce) return { ...out, kind: 'rim_out', conf: 0.7 };
  // Halka hizasında çemberin üstünden geçti ama halkayı yanda kesti: çembere değip yana yuvarlandı (sekmesiz)
  if (out.dx !== undefined && Math.abs(out.dx) > cfg.sideRim && nearest <= cfg.touchRim) return { ...out, kind: 'rim_out', conf: 0.55 };
  if (out.dx !== undefined && Math.abs(out.dx) > cfg.sideRim) return { ...out, kind: out.dx > 0 ? 'right' : 'left', conf: 0.8 };
  if (out.depth !== undefined && out.depth > cfg.depthRatio) return { ...out, kind: 'short', conf: 0.5 };
  if (out.depth !== undefined && out.depth < 1 / cfg.depthRatio) return { ...out, kind: 'long', conf: 0.5 };
  return out;
}
