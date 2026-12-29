// Kamera yer tutucusunun saha çizimi: gerçek saha ölçülerini (FIBA) perspektifle izdüşürüp SVG metni üretir.
// Dünya: x yanal (m, + sağ), y dip çizgiden sahaya (m), z yükseklik (m). Kamera üçlük yayının gerisinde, potaya bakar.
// Tasarım önizlemesi: hoopsight output/preview_ui/scene.js (onaylı, 2026-12-29).

type Pt = { x: number; y: number; d: number };
type Proj = (x: number, y: number, z?: number) => Pt;
export type CourtSceneOpts = { detected?: boolean; missingRight3?: boolean; missingLeft3?: boolean; showLines?: boolean };

function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}
const f1 = (v: number) => v.toFixed(1);

function makeCam(W: number, H: number, landscape: boolean) {
  // Kamera: dikeyde biraz daha geride ve yüksekte (dar kadraj), yatayda üçlüğün 2,5 m gerisinde
  // Dikeyde daha yüksekten bakılır (panel altta kaldığı için boyalı alan ekranın ortasına gelsin)
  const cy = landscape ? 11.5 : 11.0;
  const ch = landscape ? 2.4 : 4.2;
  const look = { y: 3.0, z: landscape ? 1.3 : 0.6 };
  const th = Math.atan2(ch - look.z, cy - look.y); // aşağı eğim
  const c = Math.cos(th), s = Math.sin(th);
  const raw = (x: number, y: number, z: number) => {
    const dx = x, dy = y - cy, dz = z - ch;
    const zc = -dy * c - dz * s; // ileri
    const yc = -dy * s + dz * c; // yukarı
    return { u: dx / zc, v: yc / zc, d: zc };
  };
  // Dikey yerleşim: panya üstü ve bir zemin noktası ekranda belirli oranlara
  // (yatay: üçlük yayının tepesi alt kenarda; dikey: serbest atış çizgisi panelin üstünde)
  const top = raw(0, 1.2, 3.95).v;
  const apex = landscape ? raw(0, 1.575 + 6.75, 0).v : raw(0, 5.8, 0).v;
  const [ty, ay] = landscape ? [0.05, 1.0] : [0.15, 0.6];
  const F = ((ay - ty) * H) / (top - apex);
  const cyPx = ty * H + F * top;
  const P: Proj = (x, y, z = 0) => {
    const r = raw(x, y, z);
    return { x: W / 2 + F * r.u, y: cyPx - F * r.v, d: r.d };
  };
  // Kameraya yakın sınır: bunun ötesindeki noktalar kameranın arkasına düşer
  return { P, F, yNear: cy - 2 };
}

/** Dünyadaki bir çizgi (z=0, xy noktaları) için genişliği perspektifle değişen şerit çokgeni. */
function ribbon(P: Proj, pts: number[][], wM = 0.05) {
  const L: Pt[] = [], R: Pt[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)]!, b = pts[Math.min(pts.length - 1, i + 1)]!;
    let nx = -(b[1]! - a[1]!), ny = b[0]! - a[0]!;
    const n = Math.hypot(nx, ny) || 1;
    nx = (nx / n) * wM / 2; ny = (ny / n) * wM / 2;
    const q = pts[i]!;
    L.push(P(q[0]! + nx, q[1]! + ny));
    R.push(P(q[0]! - nx, q[1]! - ny));
  }
  return 'M' + [...L, ...R.reverse()].map((p) => `${f1(p.x)} ${f1(p.y)}`).join('L') + 'Z';
}
const polyline = (P: Proj, pts: number[][]) => 'M' + pts.map(([x, y, z]) => { const p = P(x!, y!, z ?? 0); return `${f1(p.x)} ${f1(p.y)}`; }).join('L');
const arcPts = (cx: number, cy: number, r: number, a0: number, a1: number, n = 48): number[][] => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + ((a1 - a0) * i) / n; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; });

export function courtScene(W: number, H: number, opts: CourtSceneOpts = {}): string {
  const landscape = W > H;
  const { P, F, yNear } = makeCam(W, H, landscape);
  const r = rng(11);
  const hz = P(0, -9, 0).y; // uzak zemin sınırı (çit dibi)
  const HOOP = { y: 1.575, z: 3.05 };
  let o = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" fill="none"><defs>
<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#04060D"/><stop offset="0.7" stop-color="#121A30"/><stop offset="1" stop-color="#1B2540"/></linearGradient>
<linearGradient id="court" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2B2F3A"/><stop offset="1" stop-color="#1A1C23"/></linearGradient>
<linearGradient id="apron" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1C1F27"/><stop offset="1" stop-color="#101116"/></linearGradient>
<linearGradient id="glass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#C9D8FF" stop-opacity="0.16"/><stop offset="1" stop-color="#C9D8FF" stop-opacity="0.05"/></linearGradient>
<linearGradient id="pole" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#1A1F29"/><stop offset="0.5" stop-color="#3A4252"/><stop offset="1" stop-color="#151920"/></linearGradient>
<radialGradient id="fl" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#FFF4D6" stop-opacity="0.55"/><stop offset="0.25" stop-color="#FFD9A0" stop-opacity="0.18"/><stop offset="1" stop-color="#FFD9A0" stop-opacity="0"/></radialGradient>
<radialGradient id="cast" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#000" stop-opacity="0.55"/><stop offset="0.6" stop-color="#000" stop-opacity="0.25"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
<linearGradient id="base" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3A3F4A"/><stop offset="1" stop-color="#22262E"/></linearGradient>
<radialGradient id="pool" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#FFC27A" stop-opacity="0.2"/><stop offset="1" stop-color="#FFC27A" stop-opacity="0"/></radialGradient>
<radialGradient id="vig" cx="0.5" cy="0.45" r="0.8"><stop offset="0.5" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.65"/></radialGradient>
</defs>`;

  // Gökyüzü, şehir silueti, bokeh
  o += `<rect width="${W}" height="${f1(hz)}" fill="url(#sky)"/>`;
  let x = 0;
  while (x < W) {
    const bw = 16 + r() * 44, bh = 18 + r() * (H * 0.09);
    o += `<rect x="${f1(x)}" y="${f1(hz - bh)}" width="${f1(bw)}" height="${f1(bh)}" fill="#0A1020"/>`;
    for (let i = 0; i < 4; i++) if (r() > 0.55) o += `<rect x="${f1(x + 3 + r() * (bw - 6))}" y="${f1(hz - bh + 5 + r() * (bh - 10))}" width="2" height="3" fill="#FFC979" fill-opacity="${(0.25 + r() * 0.4).toFixed(2)}"/>`;
    x += bw + 2;
  }
  for (let i = 0; i < Math.round(W / 18); i++) {
    const c = r() > 0.6 ? '#FF8A4C' : r() > 0.5 ? '#FFE2B0' : '#9DB7FF';
    o += `<circle cx="${f1(r() * W)}" cy="${f1(hz - 10 - r() * H * 0.08)}" r="${f1(2 + r() * 6)}" fill="${c}" fill-opacity="${(0.06 + r() * 0.18).toFixed(2)}"/>`;
  }
  // Tel çit (uzak, ince ızgara)
  const fenceTop = hz - H * (landscape ? 0.1 : 0.065);
  o += `<g stroke="#8E9AB3" stroke-opacity="0.12" stroke-width="0.8">`;
  for (let fx = -10; fx < W + 10; fx += 9) o += `<path d="M${f1(fx)} ${f1(hz)}L${f1(fx + 9)} ${f1(fenceTop)}M${f1(fx + 9)} ${f1(hz)}L${f1(fx)} ${f1(fenceTop)}"/>`;
  o += `</g><path d="M0 ${f1(fenceTop)}H${W}" stroke="#8E9AB3" stroke-opacity="0.25" stroke-width="1.2"/>`;
  // Projektörler: yumuşak parlama (hüzme yok)
  for (const px of [W * 0.1, W * 0.9]) {
    const top = Math.max(H * 0.03, hz - H * (landscape ? 0.34 : 0.26));
    o += `<rect x="${f1(px - 2.5)}" y="${f1(top)}" width="5" height="${f1(hz - top + 4)}" fill="#1E2430"/>`;
    o += `<rect x="${f1(px - 16)}" y="${f1(top - 6)}" width="32" height="12" rx="2" fill="#E8EEF8"/><circle cx="${f1(px)}" cy="${f1(top)}" r="${f1(Math.min(W, H) * 0.45)}" fill="url(#fl)"/>`;
  }

  // Zemin: saha dışı + saha (kenar çizgileri arası) + ışık havuzu
  const quad = (pts: number[][]) => 'M' + pts.map(([a, b]) => { const p = P(a!, b!); return `${f1(p.x)} ${f1(p.y)}`; }).join('L') + 'Z';
  o += `<rect y="${f1(hz)}" width="${W}" height="${f1(H - hz)}" fill="url(#apron)"/>`;
  o += `<path d="${quad([[-7.5, -2], [7.5, -2], [7.5, yNear], [-7.5, yNear]])}" fill="url(#court)"/>`;
  // Zemin dokusu: sahaya paralel ince çizgiler (perspektifle sıklaşır)
  o += `<g fill="none" stroke="#FFFFFF" stroke-opacity="0.025" stroke-width="1">`;
  for (let gx = -7.5; gx <= 7.5; gx += 0.5) o += `<path d="${polyline(P, [[gx, -2], [gx, yNear]])}"/>`;
  o += `</g>`;
  const pc = P(0, 5.5);
  o += `<ellipse cx="${f1(pc.x)}" cy="${f1(pc.y)}" rx="${f1(W * 0.6)}" ry="${f1((H - hz) * 0.42)}" fill="url(#pool)"/>`;
  // Boyalı alan dolgusu
  o += `<path d="${quad([[-2.45, 0], [2.45, 0], [2.45, 5.8], [-2.45, 5.8]])}" fill="#FF5A1F" fill-opacity="0.13"/>`;

  // Saha çizgileri
  const lime = '#C6FF3D';
  const det = !!opts.detected;
  const col = det ? lime : '#FFFFFF';
  const op = det ? 1 : 0.55;
  const cornerY = HOOP.y + Math.sqrt(6.75 ** 2 - 6.6 ** 2);
  const a3 = Math.atan2(cornerY - HOOP.y, 6.6);
  const leftArc = [[-6.6, 0], ...arcPts(0, HOOP.y, 6.75, Math.PI - a3, Math.PI / 2, 40)];
  const rightArc = [...arcPts(0, HOOP.y, 6.75, Math.PI / 2, a3, 40), [6.6, 0]];
  const lines: { pts: number[][]; w?: number; side?: 'L' | 'R' }[] = [
    { pts: [[-7.5, 0], [7.5, 0]] },
    { pts: [[-7.5, 0], [-7.5, yNear]] },
    { pts: [[7.5, 0], [7.5, yNear]] },
    { pts: [[-2.45, 0], [-2.45, 5.8], [2.45, 5.8], [2.45, 0]] },
    { pts: arcPts(0, 5.8, 1.8, 0, Math.PI, 40) },
    { pts: arcPts(0, HOOP.y, 1.25, 0.05, Math.PI - 0.05, 30), w: 0.04 },
    { pts: leftArc, side: 'L' },
    { pts: rightArc, side: 'R' },
  ];
  // Serbest atış çemberinin boyalı alan içindeki yarısı kesikli
  const dashed = arcPts(0, 5.8, 1.8, Math.PI, 2 * Math.PI, 40);
  const showLines = opts.showLines !== false;
  for (const ln of showLines ? lines : []) {
    const miss = (ln.side === 'R' && opts.missingRight3) || (ln.side === 'L' && opts.missingLeft3);
    const d = ribbon(P, ln.pts, ln.w ?? 0.05);
    if (miss) {
      const c = ln.side === 'L' ? '#FF5A1F' : '#FFFFFF';
      o += `<path d="${polyline(P, ln.pts)}" fill="none" stroke="${c}" stroke-opacity="${ln.side === 'L' ? 0.9 : 0.4}" stroke-width="2" stroke-dasharray="8 8" stroke-linecap="round"/>`;
      continue;
    }
    if (det) o += `<path d="${d}" fill="${lime}" fill-opacity="0.18" stroke="${lime}" stroke-opacity="0.18" stroke-width="7" stroke-linejoin="round"/>`;
    o += `<path d="${d}" fill="${col}" fill-opacity="${op}" stroke="${col}" stroke-opacity="${op}" stroke-width="0.8" stroke-linejoin="round"/>`;
  }
  if (showLines) o += `<path d="${polyline(P, dashed)}" fill="none" stroke="${col}" stroke-opacity="${op * 0.6}" stroke-width="1.5" stroke-dasharray="5 6"/>`;
  // Boyalı alan kenarındaki yer işaretleri
  if (showLines) for (const sx of [-1, 1]) for (const yy of [1.75, 2.6, 3.45, 4.3]) o += `<path d="${ribbon(P, [[sx * 2.45, yy], [sx * 2.6, yy]], 0.05)}" fill="${col}" fill-opacity="${op}"/>`;

  // Pota: direk (dip çizginin gerisinde), kol, panya, çember, file
  const pole = { y: -1.0 };
  const BASE = { hw: 0.32, hd: 0.32, h: 0.14 }; // beton kaide (yarı genişlik, yarı derinlik, yükseklik)
  const pb = P(0, pole.y, BASE.h), pt = P(0, pole.y, 3.35);
  const pw = Math.max(5, (F * 0.2) / pb.d);
  // Temas gölgesi: kaidenin altında yumuşak, hafif kameraya doğru yayılan
  const g0 = P(0, pole.y + 0.15, 0), gL = P(-0.9, pole.y + 0.15, 0), gF = P(0, pole.y + 0.75, 0);
  o += `<ellipse cx="${f1(g0.x)}" cy="${f1(g0.y)}" rx="${f1((g0.x - gL.x) * 1.0)}" ry="${f1(Math.max(3, (gF.y - g0.y) * 1.2))}" fill="url(#cast)"/>`;
  // Kaide: üst yüz (dörtgen) + ön yüz
  const q = (pts: Pt[]) => 'M' + pts.map((p) => `${f1(p.x)} ${f1(p.y)}`).join('L') + 'Z';
  const tFL = P(-BASE.hw, pole.y + BASE.hd, BASE.h), tFR = P(BASE.hw, pole.y + BASE.hd, BASE.h);
  const tBL = P(-BASE.hw, pole.y - BASE.hd, BASE.h), tBR = P(BASE.hw, pole.y - BASE.hd, BASE.h);
  const fBL = P(-BASE.hw, pole.y + BASE.hd, 0), fBR = P(BASE.hw, pole.y + BASE.hd, 0);
  o += `<path d="${q([tFL, tFR, fBR, fBL])}" fill="url(#base)"/>`;
  o += `<path d="${q([tBL, tBR, tFR, tFL])}" fill="#4A505C"/>`;
  o += `<path d="M${f1(tFL.x)} ${f1(tFL.y)}L${f1(tFR.x)} ${f1(tFR.y)}" stroke="#FFFFFF" stroke-opacity="0.18" stroke-width="1"/>`;
  // Direk (kaidenin ortasından), koruma pedi alt kısımda
  o += `<rect x="${f1(pb.x - pw / 2)}" y="${f1(pt.y)}" width="${f1(pw)}" height="${f1(pb.y - pt.y)}" fill="url(#pole)"/>`;
  const padTop = P(0, pole.y, 1.8), padBot = P(0, pole.y, BASE.h + 0.02);
  o += `<rect x="${f1(pb.x - pw * 0.75)}" y="${f1(padTop.y)}" width="${f1(pw * 1.5)}" height="${f1(padBot.y - padTop.y)}" rx="${f1(pw * 0.3)}" fill="#27303F"/><rect x="${f1(pb.x - pw * 0.75)}" y="${f1(padTop.y)}" width="${f1(pw * 0.45)}" height="${f1(padBot.y - padTop.y)}" rx="${f1(pw * 0.2)}" fill="#FFFFFF" fill-opacity="0.12"/>`;
  // Pedin kaideye oturduğu yerde ince gölge
  o += `<ellipse cx="${f1(padBot.x)}" cy="${f1(padBot.y)}" rx="${f1(pw * 0.8)}" ry="${f1(Math.max(1.5, pw * 0.15))}" fill="#000" fill-opacity="0.35"/>`;
  // Kol (direk tepesinden panya arkasına)
  const armA = P(0, pole.y, 3.3), armB = P(0, 1.15, 3.3), armC = P(0, pole.y, 2.95), armD = P(0, 1.15, 3.1);
  o += `<path d="M${f1(armA.x - pw * 0.35)} ${f1(armA.y)}L${f1(armB.x - pw * 0.3)} ${f1(armB.y)}L${f1(armD.x - pw * 0.3)} ${f1(armD.y)}L${f1(armC.x - pw * 0.35)} ${f1(armC.y)}Z" fill="#2A303C"/>`;
  // Panya
  const bd = (xx: number, zz: number) => P(xx, 1.2, zz);
  const b0 = bd(-0.9, 3.95), b1 = bd(0.9, 2.9);
  o += `<rect x="${f1(b0.x)}" y="${f1(b0.y)}" width="${f1(b1.x - b0.x)}" height="${f1(b1.y - b0.y)}" fill="url(#glass)" stroke="#F4F7FF" stroke-opacity="0.9" stroke-width="${f1(Math.max(2, (F * 0.05) / b0.d))}"/>`;
  const s0 = bd(-0.295, 3.5), s1 = bd(0.295, 3.05);
  o += `<rect x="${f1(s0.x)}" y="${f1(s0.y)}" width="${f1(s1.x - s0.x)}" height="${f1(s1.y - s0.y)}" fill="none" stroke="#F4F7FF" stroke-opacity="0.85" stroke-width="${f1(Math.max(1.5, (F * 0.05) / b0.d))}"/>`;
  // Çember ve file
  const ring = (rr: number, zz: number, a0: number, a1: number, n = 24): number[][] => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + ((a1 - a0) * i) / n; return [rr * Math.cos(a), HOOP.y + rr * Math.sin(a), zz]; });
  const rimW = Math.max(2.5, (F * 0.03) / P(0, HOOP.y, HOOP.z).d);
  o += `<path d="${polyline(P, ring(0.225, HOOP.z, Math.PI, 2 * Math.PI))}" fill="none" stroke="#E2531B" stroke-width="${f1(rimW)}" stroke-linecap="round"/>`;
  const N = 12, netBot = HOOP.z - 0.42, netMid = HOOP.z - 0.2;
  let net = '';
  for (let i = 0; i < N; i++) {
    const a = (i / N) * 2 * Math.PI;
    const a2 = ((i + 0.5) / N) * 2 * Math.PI, a3n = ((i + 1) / N) * 2 * Math.PI;
    const top = [0.225 * Math.cos(a), HOOP.y + 0.225 * Math.sin(a), HOOP.z];
    const mid = [0.18 * Math.cos(a2), HOOP.y + 0.18 * Math.sin(a2), netMid];
    const midB = [0.18 * Math.cos(a2 - (1 / N) * 2 * Math.PI), HOOP.y + 0.18 * Math.sin(a2 - (1 / N) * 2 * Math.PI), netMid];
    const bot = [0.13 * Math.cos(a3n), HOOP.y + 0.13 * Math.sin(a3n), netBot];
    net += `<path d="${polyline(P, [top, mid, bot])}"/><path d="${polyline(P, [top, midB])}"/>`;
  }
  o += `<g fill="none" stroke="#F4F7FF" stroke-opacity="0.55" stroke-width="1">${net}<path d="${polyline(P, ring(0.13, netBot, 0, 2 * Math.PI, 24))}"/></g>`;
  o += `<path d="${polyline(P, ring(0.225, HOOP.z, 0, Math.PI))}" fill="none" stroke="#FF5A1F" stroke-width="${f1(rimW + 0.5)}" stroke-linecap="round"/>`;
  // Çember bağlantısı
  const br0 = P(0, 1.2, HOOP.z), br1 = P(0, HOOP.y - 0.225, HOOP.z);
  o += `<path d="M${f1(br0.x)} ${f1(br0.y)}L${f1(br1.x)} ${f1(br1.y)}" stroke="#E2531B" stroke-width="${f1(rimW)}"/>`;

  o += `<rect width="${W}" height="${H}" fill="url(#vig)"/></svg>`;
  return o;
}

