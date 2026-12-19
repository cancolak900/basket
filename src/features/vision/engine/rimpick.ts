// OTOMATİK KOPYA: hoopsight/engine/src/rimpick.ts @ 927d7d4. Elle düzenlemeyin; tools/app/sync_engine.sh ile güncelleyin.
// Başlangıçta hangi çemberin izleneceği. Karede birden çok pota olabilir (yan sahalar, kenarda yarım görünen pota):
// en yüksek skorlu tespit her zaman şutörün attığı pota değildir.

import type { Detection } from './types';

export type RimPickOptions = {
  minScore: number;
  /** Kenar payı (kare genişliğinin oranı): kutusu kenara bu kadar yakın çember kesik sayılır. */
  edgeFrac: number;
  /** Oyuncuya yatay yakınlık bonusu (skora eklenir, en fazla). Varsayılan kapalı: köşeden atan oyuncu yandaki uzak potaya yakın düşüyor. */
  playerBonus: number;
  /** Bonusun yarıya düştüğü yatay uzaklık (kare genişliğinin oranı). */
  playerScale: number;
  /** Oyuncu kutusu en düşük skoru. */
  playerMinScore: number;
};

export const DEFAULT_RIM_PICK: RimPickOptions = { minScore: 0.3, edgeFrac: 0.006, playerBonus: 0, playerScale: 0.2, playerMinScore: 0.5 };

export type RimPick = { rim: Detection; rank: number; edge: boolean; playerDx: number | null };

const iou = (a: Detection, b: Detection): number => {
  const ix = Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1));
  const iy = Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1));
  const i = ix * iy;
  return i / ((a.x2 - a.x1) * (a.y2 - a.y1) + (b.x2 - b.x1) * (b.y2 - b.y1) - i || 1);
};

/**
 * Adayları sıralar: kesik (kenara değen) çemberler yalnızca başka aday yoksa; kalanlar skor + oyuncu yakınlığı.
 * `players` verilmezse aynı listedeki 'player' tespitleri kullanılır.
 */
export function rankRims(dets: Detection[], width: number, height: number, opts: Partial<RimPickOptions> = {}, players?: Detection[]): RimPick[] {
  const o = { ...DEFAULT_RIM_PICK, ...opts };
  const m = o.edgeFrac * width;
  const rims: Detection[] = [];
  for (const d of [...dets].filter((x) => x.cls === 'rim' && x.score >= o.minScore).sort((a, b) => b.score - a.score)) {
    if (!rims.some((r) => iou(r, d) > 0.3)) rims.push(d); // aynı çemberin üst üste kutuları tek aday
  }
  const ps = (players ?? dets).filter((d) => d.cls === 'player' && d.score >= o.playerMinScore);
  const out = rims.map((rim): RimPick => {
    const edge = rim.x1 <= m || rim.x2 >= width - m || rim.y1 <= m || rim.y2 >= height - m;
    const cx = (rim.x1 + rim.x2) / 2;
    let playerDx: number | null = null;
    for (const p of ps) {
      const dx = Math.abs((p.x1 + p.x2) / 2 - cx) / width;
      if (playerDx === null || dx < playerDx) playerDx = dx;
    }
    const bonus = playerDx === null ? 0 : o.playerBonus / (1 + (playerDx / o.playerScale) ** 2);
    return { rim, rank: rim.score + bonus, edge, playerDx };
  });
  return out.sort((a, b) => Number(a.edge) - Number(b.edge) || b.rank - a.rank);
}

/** İzlenecek çember (yoksa undefined). */
export function pickRim(dets: Detection[], width: number, height: number, opts: Partial<RimPickOptions> = {}, players?: Detection[]): Detection | undefined {
  return rankRims(dets, width, height, opts, players)[0]?.rim;
}
