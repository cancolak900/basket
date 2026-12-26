import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, Ellipse, G, Line, Path, RadialGradient, Rect, Stop } from 'react-native-svg';

import { Text } from '@/components/ui/text';

import type { FormErrorId, MissInfo, MissKind, PositionCode, ShotEvent, TrailPoint } from './engine';
import { frameToScreen, type Box } from './geometry';
import type { FrameDets } from './use-basket-vision';

// Kamera üstü canlı çizim (Ball AI tarzı): parlayan top izi, top halkası, çember, şutörün iskeleti, bırakış açısı yayı
// ve çemberin üstünde süzülen şut kartı. Renkler tema jetonlarından (oyun ekranları her zaman koyu): marka turuncusu,
// basket limon yeşili (game/make), ıska gri (game/miss).

const C = { brand: '#FF5A1F', make: '#C6FF3D', miss: '#CBD5E1', white: '#FFFFFF', hud: 'rgba(11,11,15,0.72)' };
const SHOT_SHOW_MS = 2600;
const SKELETON: [number, number][] = [[5, 7], [7, 9], [6, 8], [8, 10], [5, 6], [5, 11], [6, 12], [11, 12], [11, 13], [13, 15], [12, 14], [14, 16]];

const POSITION_TR: Record<PositionCode, string> = {
  POTA_ALTI: 'Pota altı', SERBEST: 'Serbest atış', SAG_KOSE: 'Sağ köşe', SAG_FORVET: 'Sağ forvet', TEPE: 'Tepe', SOL_FORVET: 'Sol forvet', SOL_KOSE: 'Sol köşe',
};
const FORM_TR: Record<FormErrorId, string> = { no_knee_bend: 'Diz bükülmedi', no_elbow_bend: 'Dirsek bükülmedi', two_hand_push: 'İki elle itti' };
const TYPE_TR: Partial<Record<ShotEvent['shotType'], string>> = { layup: 'Turnike', dunk: 'Smaç', free_throw: 'Serbest atış' };
const MISS_TR: Partial<Record<MissKind, string>> = { airball: 'Hava topu', left: 'Soldan kaçtı', right: 'Sağdan kaçtı', short: 'Kısa', long: 'Uzun', rim_out: 'Çemberden döndü' };

/** Iska nedeni (bilinmiyorsa undefined); çemberden dönende yönü de söyler. */
export function missLabel(m: MissInfo | undefined): string | undefined {
  if (!m || m.kind === 'unknown') return undefined;
  if (m.kind === 'rim_out') return (m.dx ?? 0) > 0.2 ? 'Çemberin sağından döndü' : (m.dx ?? 0) < -0.2 ? 'Çemberin solundan döndü' : MISS_TR.rim_out;
  return MISS_TR[m.kind];
}
/** Sonuç ekranındaki ıska nedeni dağılımı için (yönsüz). */
export const missKindLabel = (k: string) => MISS_TR[k as MissKind] ?? k;
export const formLabel = (id: string) => FORM_TR[id as FormErrorId] ?? id;
/** Odak bilinmeyip varsayıldıysa açılar tahmini: canlı sitedeki gibi '*' ile. */
const est = (r: ShotEvent['release']) => (r?.distanceSource === 'size_assumed_focal' ? '*' : '');
export const fmtSec = (ms: number) => (ms / 1000).toFixed(2).replace('.', ',');

type Props = {
  frame: FrameDets | null;
  /** Motorun canlı top izi (debugState().trail). */
  liveTrail?: TrailPoint[];
  rim?: Box;
  last?: ShotEvent;
  viewW: number;
  viewH: number;
  skeleton?: boolean;
  /** Şut kartında BASKET/ISKA başlığı (oyun ekranında kendi sonucu varsa kapatılır). */
  showResult?: boolean;
};

/** Şutun gösterim süresi içinde 0→1 ilerleme (yoksa undefined). */
function shotAge(last: ShotEvent | undefined, now: number): number | undefined {
  if (!last) return undefined;
  const a = now - last.t;
  return a >= 0 && a < SHOT_SHOW_MS ? a / SHOT_SHOW_MS : undefined;
}

export function VisionOverlay({ frame, liveTrail, rim, last, viewW, viewH, skeleton = true, showResult = true }: Props) {
  const fw = frame?.w ?? 1920;
  const fh = frame?.h ?? 1080;
  const now = frame?.t ?? 0;
  const aspect = fw / fh;
  const pt = (x: number, y: number) => {
    const s = frameToScreen({ x1: x / fw, y1: y / fh, x2: x / fw, y2: y / fh }, aspect, viewW, viewH);
    return { x: s.x1, y: s.y1 };
  };
  const box = (b: Box) => frameToScreen({ x1: b.x1 / fw, y1: b.y1 / fh, x2: b.x2 / fw, y2: b.y2 / fh }, aspect, viewW, viewH);
  const scale = box({ x1: 0, y1: 0, x2: 1, y2: 0 }).x2 - box({ x1: 0, y1: 0, x2: 0, y2: 0 }).x2; // ekran px / kare px

  const age = shotAge(last, now);
  const showShot = age !== undefined && !!last?.trail?.length;
  const trail = showShot ? last!.trail! : (liveTrail ?? []);
  const trailColor = showShot ? (last!.made ? C.make : C.miss) : C.brand;
  const fade = showShot ? Math.min(1, (1 - age!) * 2.5) : 1;

  // Top izi: kuyruğa doğru incelen ve solan parçalar + altında geniş, soluk parlama
  const pts = trail.map((p) => ({ ...pt(p.x, p.y), w: p.w * scale, filled: !!p.filled }));
  const segs = pts.slice(1).map((p, i) => {
    const a = pts[i]!;
    const k = (i + 1) / pts.length;
    return { a, b: p, k, filled: p.filled || a.filled };
  });
  const head = !showShot && pts.length && liveTrail?.length && now - liveTrail[liveTrail.length - 1]!.t < 200 ? pts[pts.length - 1] : undefined;

  // Çember: halka çember kutusunun üstünde (kutu fileyi de içerir)
  const rimS = rim ? box(rim) : undefined;
  const ring = rimS ? { cx: (rimS.x1 + rimS.x2) / 2, cy: rimS.y1 + 0.1 * (rimS.x2 - rimS.x1), rx: (rimS.x2 - rimS.x1) / 2, ry: 0.16 * (rimS.x2 - rimS.x1) } : undefined;
  const madePulse = showShot && last!.made ? age! : undefined;

  const poses = skeleton ? (frame?.poses ?? []) : [];

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg width={viewW} height={viewH}>
        <Defs>
          <RadialGradient id="ballGlow" cx="50%" cy="50%" r="50%">
            <Stop offset="0%" stopColor={C.brand} stopOpacity={0.55} />
            <Stop offset="100%" stopColor={C.brand} stopOpacity={0} />
          </RadialGradient>
        </Defs>

        {ring ? (
          <G>
            <Ellipse cx={ring.cx} cy={ring.cy} rx={ring.rx} ry={ring.ry} stroke={madePulse !== undefined ? C.make : C.white} strokeOpacity={madePulse !== undefined ? 0.95 : 0.35} strokeWidth={madePulse !== undefined ? 4 : 2} fill="none" />
            {madePulse !== undefined && madePulse < 0.5 ? (
              <Ellipse cx={ring.cx} cy={ring.cy} rx={ring.rx * (1 + madePulse * 2.4)} ry={ring.ry * (1 + madePulse * 2.4)} stroke={C.make} strokeOpacity={1 - madePulse * 2} strokeWidth={3} fill="none" />
            ) : null}
          </G>
        ) : null}

        {poses.map((p, pi) => (
          <G key={`p${pi}`}>
            {SKELETON.filter(([a, b]) => p.kps[a]![2] >= 0.3 && p.kps[b]![2] >= 0.3).map(([a, b], i) => {
              const s = pt(p.kps[a]![0], p.kps[a]![1]);
              const e = pt(p.kps[b]![0], p.kps[b]![1]);
              return (
                <G key={i}>
                  <Line x1={s.x} y1={s.y} x2={e.x} y2={e.y} stroke="#000" strokeOpacity={0.35} strokeWidth={5} strokeLinecap="round" />
                  <Line x1={s.x} y1={s.y} x2={e.x} y2={e.y} stroke={C.white} strokeOpacity={0.9} strokeWidth={2.5} strokeLinecap="round" />
                </G>
              );
            })}
            {p.kps.map(([x, y, c], i) => {
              if (c < 0.3 || i < 5) return null;
              const s = pt(x, y);
              return <Circle key={`j${i}`} cx={s.x} cy={s.y} r={4} fill={C.brand} stroke={C.white} strokeWidth={1.5} />;
            })}
          </G>
        ))}

        <G opacity={fade}>
          {segs.map((s, i) => (
            <Line key={`g${i}`} x1={s.a.x} y1={s.a.y} x2={s.b.x} y2={s.b.y} stroke={trailColor} strokeOpacity={0.18 * s.k} strokeWidth={4 + 14 * s.k} strokeLinecap="round" />
          ))}
          {segs.map((s, i) => (
            <Line
              key={`s${i}`}
              x1={s.a.x} y1={s.a.y} x2={s.b.x} y2={s.b.y}
              stroke={trailColor}
              strokeOpacity={(s.filled ? 0.55 : 1) * (0.25 + 0.75 * s.k)}
              strokeWidth={1.5 + 4.5 * s.k}
              strokeLinecap="round"
              strokeDasharray={s.filled ? '3 7' : undefined}
            />
          ))}
        </G>

        {head ? (
          <G>
            <Circle cx={head.x} cy={head.y} r={Math.max(14, head.w * 1.4)} fill="url(#ballGlow)" />
            <Circle cx={head.x} cy={head.y} r={Math.max(7, head.w * 0.62)} stroke={C.white} strokeWidth={2.5} fill="none" />
          </G>
        ) : null}

      </Svg>

      {showShot && ring ? <ShotCard ev={last!} anchor={ring} viewW={viewW} opacity={fade} showResult={showResult} /> : null}
    </View>
  );
}

/** Çemberin üstünde süzülen şut kartı: sonuç + bilgi çipleri. */
function ShotCard({ ev, anchor, viewW, opacity, showResult }: { ev: ShotEvent; anchor: { cx: number; cy: number; ry: number }; viewW: number; opacity: number; showResult: boolean }) {
  const chips: { label: string; tone?: 'warn' | 'accent' }[] = [];
  const miss = ev.made ? undefined : missLabel(ev.miss);
  if (miss) chips.push({ label: miss, tone: 'warn' });
  if (ev.points === 2 || ev.points === 3) chips.push({ label: `${ev.points} sayı`, tone: 'accent' });
  if (TYPE_TR[ev.shotType]) chips.push({ label: TYPE_TR[ev.shotType]! });
  if (ev.position?.code) chips.push({ label: POSITION_TR[ev.position.code] });
  const r = ev.release;
  if (r?.angleDeg != null) chips.push({ label: `Açı ${Math.round(r.angleDeg)}°${est(r)}` });
  if (r?.releaseMs != null) chips.push({ label: `Bırakış ${fmtSec(r.releaseMs)} sn` });
  if (r?.entryAngleDeg != null) chips.push({ label: `Giriş ${Math.round(r.entryAngleDeg)}°${est(r)}` });
  if (r?.peakHeightM != null) chips.push({ label: `Tepe ${r.peakHeightM.toFixed(1).replace('.', ',')} m` });
  for (const f of ev.form ?? []) chips.push({ label: FORM_TR[f.id], tone: 'warn' });
  if (!showResult && !chips.length) return null;
  const W = Math.min(420, viewW - 24);
  const left = Math.max(12, Math.min(viewW - W - 12, anchor.cx - W / 2));
  return (
    <View style={[styles.card, { left, width: W, bottom: undefined, top: Math.max(8, anchor.cy - anchor.ry - 64 - (showResult ? 34 : 0)), opacity }]}>
      {showResult ? (
        <Text variant="title/m" style={{ color: ev.made ? C.make : C.miss, textAlign: 'center' }}>
          {ev.made ? 'BASKET' : 'ISKA'}
        </Text>
      ) : null}
      <View style={styles.chips}>
        {chips.map((c, i) => (
          <View key={i} style={[styles.chip, c.tone === 'warn' ? styles.chipWarn : c.tone === 'accent' ? styles.chipAccent : null]}>
            <Text variant="label/s" style={{ color: c.tone === 'warn' ? '#0F172A' : c.tone === 'accent' ? '#0F172A' : C.white }}>
              {c.label}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/** Yarım saha üzerinde şut haritası (konumu bilinen şutlar): basket yeşil, ıska gri; son şut büyük. */
export function ShotMap({ events, size = 150 }: { events: ShotEvent[]; size?: number }) {
  const H = size * 0.94;
  const sc = size / 15; // 15 m genişlik
  const hx = size / 2, hy = 1.575 * sc;
  const shots = events.filter((e) => e.position);
  const p = (e: ShotEvent) => {
    const a = (e.position!.angleDeg * Math.PI) / 180;
    // 0° sağ dip çizgi (oyuncunun sağı = haritada sağ), 90° tepe
    return { x: hx + Math.cos(a) * e.position!.distanceM * sc, y: hy + Math.sin(a) * e.position!.distanceM * sc };
  };
  const r3 = 6.75 * sc;
  const corner = Math.sqrt(Math.max(0, r3 * r3 - (6.6 * sc) ** 2));
  return (
    <View style={[styles.map, { width: size + 16, height: H + 16 }]}>
      <Svg width={size} height={H}>
        <Rect x={0} y={0} width={size} height={H} rx={8} fill="rgba(255,255,255,0.04)" stroke="rgba(255,255,255,0.35)" />
        <Rect x={hx - 2.45 * sc} y={0} width={4.9 * sc} height={5.8 * sc} fill="rgba(255,90,31,0.12)" stroke="rgba(255,255,255,0.35)" />
        <Path d={`M ${hx - 6.6 * sc} 0 L ${hx - 6.6 * sc} ${hy + corner} A ${r3} ${r3} 0 0 0 ${hx + 6.6 * sc} ${hy + corner} L ${hx + 6.6 * sc} 0`} stroke="rgba(255,255,255,0.6)" strokeWidth={1.5} fill="none" />
        <Line x1={hx - 0.9 * sc} y1={1.2 * sc} x2={hx + 0.9 * sc} y2={1.2 * sc} stroke={C.white} strokeWidth={2} />
        <Circle cx={hx} cy={hy} r={0.23 * sc + 1} stroke={C.brand} strokeWidth={2} fill="none" />
        {shots.map((e, i) => {
          const q = p(e);
          const lastOne = i === shots.length - 1;
          return e.made ? (
            <Circle key={i} cx={q.x} cy={q.y} r={lastOne ? 6 : 4} fill={C.make} stroke={lastOne ? C.white : 'none'} strokeWidth={1.5} />
          ) : (
            <G key={i} stroke={lastOne ? C.white : C.miss} strokeWidth={lastOne ? 2.5 : 2}>
              <Line x1={q.x - 4} y1={q.y - 4} x2={q.x + 4} y2={q.y + 4} />
              <Line x1={q.x - 4} y1={q.y + 4} x2={q.x + 4} y2={q.y - 4} />
            </G>
          );
        })}
      </Svg>
    </View>
  );
}

/** Bırakış açısı göstergesi: yarım daire (0° sol, 90° tepe), ideal bant 45–55°, iğne; altında bırakış süresi. */
export function ReleaseGauge({ ev, now }: { ev?: ShotEvent; now: number }) {
  const r = ev?.release;
  if (!ev || !r || (r.angleDeg == null && r.releaseMs == null) || now - ev.t < 0 || now - ev.t > SHOT_SHOW_MS) return null;
  const W = 140, cx = W / 2, cy = 72, R = 58;
  const pol = (d: number, rr: number) => ({ x: cx - rr * Math.cos((d * Math.PI) / 180), y: cy - rr * Math.sin((d * Math.PI) / 180) });
  const arc = (d0: number, d1: number) => {
    const a = pol(d0, R), b = pol(d1, R);
    return `M ${a.x} ${a.y} A ${R} ${R} 0 0 1 ${b.x} ${b.y}`;
  };
  const a = r.angleDeg != null ? Math.max(0, Math.min(90, r.angleDeg)) : undefined;
  const tip = a !== undefined ? pol(a, R - 12) : undefined;
  const opacity = Math.min(1, (1 - (now - ev.t) / SHOT_SHOW_MS) * 2.5);
  return (
    <View style={[styles.gauge, { opacity }]} pointerEvents="none">
      <Text variant="label/xs" style={{ color: '#94A3B8' }}>Bırakış açısı</Text>
      <Svg width={W} height={78}>
        <Path d={arc(0, 180)} stroke="rgba(255,255,255,0.14)" strokeWidth={8} strokeLinecap="round" fill="none" />
        <Path d={arc(45, 55)} stroke="rgba(198,255,61,0.35)" strokeWidth={8} fill="none" />
        {a !== undefined ? <Path d={arc(0, a)} stroke={C.make} strokeWidth={8} strokeLinecap="round" fill="none" /> : null}
        {tip ? <Line x1={cx} y1={cy} x2={tip.x} y2={tip.y} stroke={C.white} strokeWidth={3} strokeLinecap="round" /> : null}
        <Circle cx={cx} cy={cy} r={4} fill={C.white} />
      </Svg>
      <Text variant="numeric" style={{ color: C.make }}>{a !== undefined ? `${Math.round(r.angleDeg!)}°${est(r)}` : '–'}</Text>
      {r.releaseMs != null ? (
        <Text variant="label/s" style={{ color: C.white }}>{`Bırakış ${fmtSec(r.releaseMs)} sn`}</Text>
      ) : null}
    </View>
  );
}

/** Seans sayacı: basket / atış ve yüzde, büyük rakamlarla. */
export function SessionStats({ events }: { events: ShotEvent[] }) {
  const made = events.filter((e) => e.made).length;
  const pct = events.length ? Math.round((made / events.length) * 100) : 0;
  return (
    <View style={styles.stats}>
      <Text variant="numeric" style={{ color: C.make }}>{made}</Text>
      <Text variant="numeric" style={{ color: C.miss }}>/{events.length}</Text>
      <Text variant="label/s" style={[styles.pct, { color: C.white }]}>{`%${pct}`}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { position: 'absolute', alignItems: 'center', gap: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6 },
  chip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: C.hud, borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)' },
  chipAccent: { backgroundColor: C.make, borderColor: C.make },
  chipWarn: { backgroundColor: C.brand, borderColor: C.brand },
  map: { padding: 8, borderRadius: 12, backgroundColor: C.hud },
  stats: { flexDirection: 'row', alignItems: 'baseline', paddingHorizontal: 14, paddingVertical: 6, borderRadius: 12, backgroundColor: C.hud },
  pct: { marginLeft: 10 },
  gauge: { alignItems: 'center', paddingHorizontal: 12, paddingTop: 8, paddingBottom: 10, borderRadius: 14, backgroundColor: C.hud },
});
