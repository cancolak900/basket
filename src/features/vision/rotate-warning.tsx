import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  interpolate,
  interpolateColor,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { Text } from '@/components/ui/text';

// "Telefonu yatay çevir" uyarısı: telefon dik durunca oyun/görüntü testi ekranının üstünde. Ekran yataya kilitli
// olduğundan içerik `rotation` kadar döndürülür (dik tutan kişi düz okusun).
//
// Animasyon (3,2 sn döngü, tek ilerleme değeri): dik telefon sallanır -> ok saat yönünde (üstten sağa) çizilir ->
// telefon aynı yönde yataya döner ve yeşile döner, ✓ belirir -> bekler -> geri döner. Hareketi azalt açıksa son hal sabit.

const C = { brand: '#FF5A1F', make: '#C6FF3D', white: '#FFFFFF', text: '#CBD5E1', hud: 'rgba(11,11,15,0.82)' };
const LOOP_MS = 3200;
const ARC_LEN = 90; // yayın çizgi uzunluğundan biraz fazla (π/2 × 56 ≈ 88)

const AnimatedPath = Animated.createAnimatedComponent(Path);

const easeInOut = (x: number) => {
  'worklet';
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
};

/** Telefonun dönüşü (derece): sallanma, yataya dönüş, bekleme, geri dönüş. */
const phoneAngle = (p: number) => {
  'worklet';
  if (p < 0.22) return interpolate(p, [0, 0.06, 0.12, 0.18, 0.22], [0, -7, 7, -4, 0]);
  if (p < 0.48) return 90 * easeInOut((p - 0.22) / 0.26);
  if (p < 0.82) return 90;
  return 90 * (1 - easeInOut((p - 0.82) / 0.18));
};

export function RotateToLandscapeWarning({ rotation, onQuit }: { rotation: number; onQuit?: () => void }) {
  const { t } = useTranslation();
  const reduced = useReducedMotion();
  const p = useSharedValue(reduced ? 0.6 : 0);

  useEffect(() => {
    if (reduced) return;
    p.value = withRepeat(withTiming(1, { duration: LOOP_MS, easing: Easing.linear }), -1, false);
  }, [p, reduced]);

  const phone = useAnimatedStyle(() => ({
    transform: [{ rotate: `${phoneAngle(p.value)}deg` }],
    borderColor: interpolateColor(p.value, [0, 0.22, 0.48, 0.82, 1], [C.white, C.white, C.make, C.make, C.white]),
  }));
  const arc = useAnimatedProps(() => ({
    strokeDashoffset: interpolate(p.value, [0, 0.2, 0.44, 1], [ARC_LEN, ARC_LEN, 0, 0]),
    strokeOpacity: interpolate(p.value, [0, 0.82, 0.92, 1], [1, 1, 0, 0]),
  }));
  const head = useAnimatedStyle(() => ({
    opacity: interpolate(p.value, [0, 0.43, 0.48, 0.82, 0.92, 1], [0, 0, 1, 1, 0, 0]),
    transform: [{ scale: interpolate(p.value, [0, 0.43, 0.48, 0.52, 1], [0.4, 0.4, 1.15, 1, 1]) }],
  }));
  const check = useAnimatedStyle(() => ({
    transform: [{ scale: interpolate(p.value, [0, 0.5, 0.58, 0.64, 0.8, 0.88, 1], [0, 0, 1.25, 1, 1, 0, 0]) }],
  }));

  return (
    <View style={styles.overlay} accessibilityViewIsModal accessibilityLiveRegion="assertive">
      <View style={[styles.msg, { transform: [{ rotate: `${rotation}deg` }] }]}>
        <View style={styles.icon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Svg width={140} height={140} style={StyleSheet.absoluteFill}>
            <AnimatedPath
              d="M 70 14 A 56 56 0 0 1 126 70"
              stroke={C.brand}
              strokeWidth={4}
              strokeLinecap="round"
              fill="none"
              strokeDasharray={ARC_LEN}
              animatedProps={arc}
            />
          </Svg>
          <Animated.View style={[styles.head, head]}>
            <Svg width={26} height={16}>
              <Path d="M 2 2 L 13 14 L 24 2" stroke={C.brand} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" fill="none" />
            </Svg>
          </Animated.View>
          <Animated.View style={[styles.phone, phone]}>
            <View style={styles.notch} />
          </Animated.View>
          <Animated.View style={[styles.check, check]}>
            <Text variant="label/m" style={styles.checkMark}>
              ✓
            </Text>
          </Animated.View>
        </View>
        <Text variant="hud/label" style={styles.title}>
          {t('game.rotateTitle')}
        </Text>
        <Text variant="body/m" style={styles.body}>
          {t('game.rotateBody')}
        </Text>
        {onQuit ? (
          <Pressable accessibilityRole="button" onPress={onQuit} style={styles.quit}>
            <Text variant="label/m" style={{ color: C.text }}>
              {t('game.quit')}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: C.hud, alignItems: 'center', justifyContent: 'center' },
  msg: { width: 320, alignItems: 'center', gap: 12 },
  icon: { width: 140, height: 140 },
  phone: { position: 'absolute', left: 52, top: 34, width: 36, height: 66, borderWidth: 4, borderRadius: 9, alignItems: 'center' },
  notch: { width: 10, height: 3, borderRadius: 2, marginTop: 4, backgroundColor: C.white },
  head: { position: 'absolute', left: 113, top: 58, width: 26, height: 16 },
  check: { position: 'absolute', left: 14, bottom: 14, width: 28, height: 28, borderRadius: 14, backgroundColor: C.make, alignItems: 'center', justifyContent: 'center' },
  checkMark: { color: '#0F172A' },
  title: { color: C.white, textAlign: 'center' },
  body: { color: C.text, textAlign: 'center' },
  quit: { marginTop: 6, paddingHorizontal: 16, paddingVertical: 10, borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)' },
});
