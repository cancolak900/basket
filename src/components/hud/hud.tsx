import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon, type IconName } from '@/components/icon/icon';
import { Text } from '@/components/ui/text';
import { useTheme } from '@/theme/theme-provider';
import { elevation } from '@/theme/tokens';

// Kamera üstü bileşenler. Zemin surface/hud, metin beyaz (oyun ekranları her zaman koyu).

const WHITE = '#FFFFFF';

/** Figma: HUD Icon Button. */
export function HudIconButton({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={[styles.iconBtn, { backgroundColor: colors['surface/hud'] }]}>
      <Icon name={icon} size={24} rawColor={WHITE} accent="brand/primary" />
    </Pressable>
  );
}

/** Figma: HUD Panel (yarı saydam kutu). */
export function HudPanel({ children, style }: { children: ReactNode; style?: object }) {
  const { colors } = useTheme();
  return <View style={[styles.panel, { backgroundColor: colors['surface/hud'] }, style]}>{children}</View>;
}

/** Figma: Camera Hint. */
export function CameraHint({ text, icon = 'info', tone = 'info' }: { text: string; icon?: IconName; tone?: 'info' | 'warning' }) {
  const { colors } = useTheme();
  const warn = tone === 'warning';
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[styles.hint, { backgroundColor: warn ? colors['game/invalid'] : colors['surface/hud'] }]}>
      <Icon name={icon} size={24} rawColor={warn ? '#0F172A' : WHITE} />
      <Text variant="title/s" style={[styles.flex, { color: warn ? '#0F172A' : WHITE }]}>
        {text}
      </Text>
    </View>
  );
}

export type CheckState = 'done' | 'pending' | 'fail';

/** Figma: Check Item. Fail rengi state/error tanımlanana kadar game/invalid. */
export function CheckItem({ state, label }: { state: CheckState; label: string }) {
  const icon: IconName = state === 'done' ? 'check-circle' : state === 'fail' ? 'close-circle' : 'loader';
  // Beyaz çizgi + turuncu vurgu (tik, çarpı, dönen çeyrek); bekleyen soluk
  const color = state === 'pending' ? '#CBD5E1' : WHITE;
  return (
    <View style={styles.check} accessibilityLabel={label} accessibilityState={{ checked: state === 'done' }}>
      <Icon name={icon} size={22} rawColor={color} accent="brand/primary" />
      <Text variant="body/l" style={{ color: state === 'pending' ? '#CBD5E1' : WHITE }}>
        {label}
      </Text>
    </View>
  );
}

/** Figma: Progress Bar. */
export function ProgressBar({ value }: { value: number }) {
  const { colors } = useTheme();
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100) }}
      style={styles.track}>
      <View style={{ width: `${Math.round(value * 100)}%`, height: 6, backgroundColor: colors['brand/primary'] }} />
    </View>
  );
}

/** Figma: Start Button (B8). */
export function StartButton({ label, disabled, onPress }: { label: string; disabled?: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.start,
        { backgroundColor: disabled ? colors['text/disabled'] : colors['brand/primary'], boxShadow: disabled ? undefined : elevation[2] },
        pressed && { opacity: 0.85 },
      ]}>
      <Icon name="play-fill" size={28} color="brand/primary-on" />
      <Text variant="title/l" color="brand/primary-on">
        {label}
      </Text>
    </Pressable>
  );
}

/** Figma: AR Placement Marker (B7). */
export function ArMarker({ label }: { label: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.ar}>
      <View style={[styles.arChip, { backgroundColor: colors['brand/primary'] }]}>
        <Icon name="smartphone" size={16} color="brand/primary-on" />
        <Text variant="label/s" color="brand/primary-on">
          {label}
        </Text>
      </View>
      <View style={[styles.ring, { borderColor: colors['brand/primary'] }]} />
    </View>
  );
}

export type ShotKind = 'make' | 'miss' | 'invalid';

/** Figma: Shot Result. Renk + ikon + metin birlikte (renk körlüğü). */
export function ShotResult({ kind, label, detail }: { kind: ShotKind; label: string; detail?: string }) {
  const { colors } = useTheme();
  const bg = kind === 'make' ? colors['game/make'] : kind === 'invalid' ? colors['game/invalid'] : colors['surface/hud'];
  const fg = kind === 'miss' ? colors['game/miss'] : '#0F172A';
  const icon: IconName = kind === 'make' ? 'check-circle' : kind === 'invalid' ? 'warning' : 'close-circle';
  return (
    <View
      accessibilityLiveRegion="assertive"
      style={[styles.shot, { backgroundColor: bg, borderColor: kind === 'miss' ? colors['game/miss'] : 'transparent', borderWidth: kind === 'miss' ? 2 : 0 }]}>
      <Icon name={icon} size={32} rawColor={fg} />
      <Text variant="hud/label" style={{ color: fg }}>
        {label}
      </Text>
      {detail ? (
        <Text variant="title/m" style={{ color: fg }}>
          {detail}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  iconBtn: { width: 44, height: 44, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  panel: { padding: 16, gap: 12, borderRadius: 4 },
  hint: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 16, borderRadius: 4 },
  check: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  track: { flex: 1, height: 6, borderRadius: 999, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.2)' },
  start: { height: 64, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  ar: { alignItems: 'center', gap: 10 },
  arChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6 },
  ring: { width: 150, height: 48, borderRadius: 999, borderWidth: 3, backgroundColor: 'rgba(255,90,31,0.25)' },
  shot: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 64, paddingLeft: 20, paddingRight: 24, borderRadius: 4, alignSelf: 'center' },
});
