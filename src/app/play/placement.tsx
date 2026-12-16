import { router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, G, Line, Path, Rect } from 'react-native-svg';

import { CourtMap } from '@/components/court/court-map';
import { Icon } from '@/components/icon/icon';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { usePortrait } from '@/features/play/use-orientation';
import { useTheme } from '@/theme/theme-provider';

/** B7 · Telefon yerleşimi: saha krokisinde iki yerleşim bölgesi (potanın iki yanı, üçlük çizgisinin 1–2 m gerisi). */
export default function Placement() {
  const { t } = useTranslation();
  usePortrait();
  const { colors } = useTheme();
  const { id, training } = useLocalSearchParams<{ id: string; training?: string }>();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const mapW = width - 32 - 20;

  return (
    <View style={[styles.flex, { backgroundColor: colors['surface/raised'], paddingTop: insets.top }]}>
      <View style={styles.top}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('common.close')} onPress={() => router.back()} hitSlop={8} style={styles.close}>
          <Icon name="close" size={24} />
        </Pressable>
        <Text variant="title/m" accessibilityRole="header">
          {t('setup.placementTitle')}
        </Text>
        <View style={styles.close} />
      </View>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: Math.max(insets.bottom, 16) }]}>
        <View style={[styles.courtWrap, { backgroundColor: colors['surface/sunken'], paddingBottom: (SPOT_H - 210) * (mapW / 340) + 6 }]}>
          <CourtMap fallback="off" width={mapW} />
          <PhoneSpots width={mapW} brand={colors['brand/primary']} />
        </View>
        <View style={styles.tips}>
          {[t('setup.tip1'), t('setup.tip1b'), t('setup.tip2'), t('setup.tip3')].map((tip) => (
            <View key={tip} style={styles.tip}>
              <View style={[styles.bullet, { backgroundColor: colors['brand/primary'] }]} />
              <Text variant="body/m" color="text/secondary" style={styles.flex1}>
                {tip}
              </Text>
            </View>
          ))}
        </View>
        <Button label={t('setup.placed')} onPress={() => router.replace({ pathname: '/play/verify', params: training ? { id, training } : { id } })} />
      </ScrollView>
    </View>
  );
}

// Kroki birimleri (CourtMap 340×210): pota (170, 28), üçlük yayının merkezi (170, 70), yarıçap 130 (≈ 6,75 m).
// Telefon yeri: potanın iki yanında, yayın 1–2 m gerisinde (yarıçap 145–175), eksenden 20–38° çapraz. Çapraz bakış
// çemberin önünden/arkasından geçen topu ayırt etmeye ve şut formunu görmeye yardım eder; şutör çemberi kapatmaz.
const SPOT_H = 250;
const O = { x: 170, y: 70 };
const RIM = { x: 170, y: 28 };
const pol = (deg: number, r: number) => ({ x: O.x + r * Math.sin((deg * Math.PI) / 180), y: O.y + r * Math.cos((deg * Math.PI) / 180) });

function band(a0: number, a1: number, r0: number, r1: number) {
  const s = a1 > a0 ? 1 : 0;
  const [p0, p1, p2, p3] = [pol(a0, r0), pol(a0, r1), pol(a1, r1), pol(a1, r0)];
  return `M${p0.x} ${p0.y} L${p1.x} ${p1.y} A${r1} ${r1} 0 0 ${1 - s} ${p2.x} ${p2.y} L${p3.x} ${p3.y} A${r0} ${r0} 0 0 ${s} ${p0.x} ${p0.y}Z`;
}

/** Krokinin üstüne iki yerleşim bölgesi, yatay telefonlar (kamera noktası potaya dönük) ve görüş çizgileri. */
function PhoneSpots({ width, brand }: { width: number; brand: string }) {
  const s = width / 340;
  return (
    <Svg width={width} height={SPOT_H * s} viewBox={`0 0 340 ${SPOT_H}`} style={styles.spots} pointerEvents="none">
      {[-1, 1].map((side) => (
        <Path key={`b${side}`} d={band(20 * side, 38 * side, 145, 175)} fill={brand} fillOpacity={0.14} stroke={brand} strokeWidth={1.2} strokeDasharray="5 3" />
      ))}
      {[-1, 1].map((side) => {
        const p = pol(29 * side, 160);
        return <Line key={`l${side}`} x1={p.x} y1={p.y} x2={RIM.x} y2={RIM.y} stroke={brand} strokeWidth={1.5} strokeDasharray="6 5" strokeOpacity={0.75} />;
      })}
      {[-1, 1].map((side) => {
        const p = pol(29 * side, 160);
        const rot = (Math.atan2(RIM.y - p.y, RIM.x - p.x) * 180) / Math.PI + 90;
        return (
          <G key={`p${side}`} transform={`translate(${p.x} ${p.y}) rotate(${rot})`}>
            <Rect x={-15} y={-8} width={30} height={16} rx={4.5} fill="#FFFFFF" stroke={brand} strokeWidth={2} />
            <Circle cx={0} cy={-4.2} r={1.9} fill={brand} />
          </G>
        );
      })}
    </Svg>
  );
}

const styles = StyleSheet.create({
  spots: { position: 'absolute', top: 0, left: 10 },
  flex: { flex: 1 },
  flex1: { flex: 1 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 8 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: 16, paddingTop: 8, gap: 20 },
  courtWrap: { paddingHorizontal: 10, alignItems: 'center', borderRadius: 4 },
  tips: { gap: 10 },
  tip: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  bullet: { width: 6, height: 6, marginTop: 7 },
});
