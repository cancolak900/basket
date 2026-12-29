import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Ellipse, Path, Rect } from 'react-native-svg';

import { Text } from '@/components/ui/text';
import { ZONE_CODES, ZONES, type ZoneCode } from '@/data/zones';
import { useTheme } from '@/theme/theme-provider';

export type ZoneState = 'default' | 'active' | 'done' | 'off';

type Props = {
  states?: Partial<Record<ZoneCode, ZoneState>>;
  /** Listede olmayan bölgelerin durumu. */
  fallback?: ZoneState;
  width?: number;
  /** HUD (kamera üstü) sürümü: koyu zemin, kapalı bölgeler soluk. */
  hud?: boolean;
  /** Hikâye kartı sürümü: zemin yok, beyaz çizgiler, yalnızca kapalı olmayan bölgeler görünür (fotoğraf üstü). */
  story?: boolean;
  /** Bölge seçimi (D5 özel challenge oluşturucu). */
  onZonePress?: (zone: ZoneCode) => void;
};

const W = 340;
const H = 210;
const MARKER = 24;
/** Altıgen işaretin çizim kutusu (sıradaki bölgenin dış halkası taşmasın): 40 birim = MARKER boyutunun 40/24'ü. */
const BOX = 40;
/** Sivri ucu yukarı-aşağı altıgen, (20, 20) merkezli. */
const hex = (r: number) =>
  'M' + [0, 1, 2, 3, 4, 5].map((i) => { const a = Math.PI / 6 + (i * Math.PI) / 3; return `${(20 + r * Math.cos(a)).toFixed(1)} ${(20 + r * Math.sin(a)).toFixed(1)}`; }).join('L') + 'Z';

/** Figma: Components / Court Map + Zone Marker. Yarım saha krokisi, 11 bölge. */
export function CourtMap({ states = {}, fallback = 'default', width = W, hud = false, story = false, onZonePress }: Props) {
  const { colors } = useTheme();
  const s = width / W;

  // Altıgen işaret (2026-12-29 ikon stili): normal beyaz çizgi, sıradaki turuncu dolu + dış halka, biten beyaz dolu + tik,
  // kapalı kesikli soluk
  const marker = (state: ZoneState) => {
    switch (state) {
      case 'active':
        return { fill: colors['brand/primary'], fillOpacity: 1, stroke: undefined, dash: undefined, fg: colors['brand/primary-on'], r: 13 };
      case 'done':
        return { fill: colors['text/primary'], fillOpacity: 1, stroke: undefined, dash: undefined, fg: colors['surface/base'], r: 12.5 };
      case 'off':
        return { fill: 'none', fillOpacity: 0, stroke: colors['text/disabled'], dash: '3 2.5', fg: colors['text/disabled'], r: 11 };
      default:
        return { fill: colors['surface/base'], fillOpacity: 0.6, stroke: colors['text/primary'], dash: undefined, fg: colors['text/primary'], r: 12.5 };
    }
  };

  const line = story ? 'rgba(255,255,255,0.9)' : '#94A3B8';
  const lineW = story ? 2.5 : 1.5;
  return (
    <View
      style={{
        width,
        height: H * s,
        backgroundColor: story ? 'transparent' : hud ? 'rgba(255,255,255,0.06)' : colors['surface/sunken'],
        borderRadius: 4,
        overflow: 'hidden',
      }}
      accessibilityRole="image">
      <Svg width={width} height={H * s} viewBox={`0 0 ${W} ${H}`} fill="none">
        <Path d="M40 0V70A126.5 126.5 0 0 0 300 70V0" stroke={line} strokeWidth={lineW} />
        <Rect x={122} y={0} width={96} height={120} stroke={line} strokeWidth={lineW} />
        <Path d="M122 120A48 48 0 0 0 218 120" stroke={line} strokeWidth={lineW} />
        <Path d="M150 14H190" stroke={line} strokeWidth={lineW} />
        <Ellipse cx={170} cy={28} rx={7} ry={7} stroke={colors['brand/primary']} strokeWidth={2} />
      </Svg>
      {ZONE_CODES.map((code) => {
        const z = ZONES[code];
        const state = states[code] ?? fallback;
        if (story && state === 'off') return null;
        const m = marker(state);
        const size = MARKER * s;
        const box = (BOX / MARKER) * size;
        return (
          <Pressable
            key={code}
            disabled={!onZonePress}
            onPress={() => onZonePress?.(code)}
            hitSlop={10}
            accessibilityRole={onZonePress ? 'button' : undefined}
            accessibilityState={onZonePress ? { selected: state === 'active' } : undefined}
            accessibilityLabel={`${z.name} ${z.range}`}
            style={[styles.marker, { left: z.x * s - box / 2, top: z.y * s - box / 2, width: box, height: box, opacity: hud && state === 'off' ? 0.5 : 1 }]}>
            <Svg width={box} height={box} viewBox={`0 0 ${BOX} ${BOX}`} style={StyleSheet.absoluteFill}>
              {state === 'active' ? <Path d={hex(17)} stroke={colors['brand/primary']} strokeOpacity={0.45} strokeWidth={1.4} fill="none" /> : null}
              <Path d={hex(m.r)} fill={m.fill} fillOpacity={m.fillOpacity} stroke={m.stroke} strokeOpacity={state === 'default' ? 0.85 : 1} strokeWidth={m.stroke ? 1.4 : 0} strokeDasharray={m.dash} />
              {state === 'done' ? <Path d="M16 20.2l2.8 2.8 5.4-5.6" stroke={m.fg} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" fill="none" /> : null}
            </Svg>
            {state === 'done' ? null : (
              <Text variant="label/s" style={{ color: m.fg, letterSpacing: 0, fontSize: (state === 'off' ? 10 : 13) * Math.max(s, 0.8), lineHeight: 16 * Math.max(s, 0.8) }}>
                {String(z.value)}
              </Text>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  marker: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
});
