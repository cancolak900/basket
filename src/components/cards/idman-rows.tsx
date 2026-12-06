import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';

import { CourtDiagram, type CourtDiagramKind } from '@/components/cards/court-diagram';
import { Icon, type IconName } from '@/components/icon/icon';
import { Card } from '@/components/ui/card';
import { IconTile } from '@/components/ui/icon-tile';
import { Tag } from '@/components/ui/tag';
import { Text } from '@/components/ui/text';
import { useTheme } from '@/theme/theme-provider';

type RowProps = {
  title: string;
  meta: string;
  icon: IconName;
  tone?: 'neutral' | 'brand' | 'lime';
  /** Verilirse ikon karosu yerine yarım saha şeması çizilir. */
  diagram?: CourtDiagramKind;
  /** Verilirse sağda "Yakında" etiketi gösterilir ve satır dokunulamaz. */
  soonLabel?: string;
  onPress?: () => void;
};

/** İdman · oyun ve bölüm satırı (Challenge List Item'ın sade hali). */
export function IdmanRow({ title, meta, icon, tone = 'neutral', diagram, soonLabel, onPress }: RowProps) {
  const pressable = !soonLabel && onPress;
  return (
    <Card
      onPress={pressable ? onPress : undefined}
      accessibilityLabel={`${title}, ${meta}`}
      style={styles.row}>
      {diagram ? <CourtDiagram kind={diagram} width={80} /> : <IconTile icon={icon} tone={tone} />}
      <View style={styles.text}>
        <Text variant="body/l">{title}</Text>
        <Text variant="body/s" color="text/tertiary">
          {meta}
        </Text>
      </View>
      {soonLabel ? <Tag label={soonLabel} /> : <Icon name="chevron-right" size={20} color="text/tertiary" />}
    </Card>
  );
}

/** İdman · form analizi kartı: zeminsiz büyük şutçu silüeti ve büyük başlıkla öne çıkan satır. Başlıktaki \n satır kırar. */
export function FormAnalysisRow({ title, meta, onPress }: { title: string; meta: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Card onPress={onPress} accessibilityLabel={`${title.replace('\n', ' ')}, ${meta}`} style={styles.featureRow}>
      <Image source={require('@/assets/images/shooter.png')} style={styles.featureArt} contentFit="contain" tintColor={colors['brand/primary']} />
      <View style={styles.featureText}>
        <Text variant="title/m">{title}</Text>
        <Text variant="body/m" color="text/tertiary">
          {meta}
        </Text>
      </View>
      <Icon name="chevron-right" size={24} color="text/tertiary" />
    </Card>
  );
}

type VideoProps = {
  title: string;
  meta: string;
  soon: boolean;
  /** Kapak görseli yoksa bu ikon soluk filigran olarak gösterilir. */
  icon: IconName;
  thumbnail?: string;
  durationSec?: number;
  soonLabel?: string;
  onPress?: () => void;
};

const formatDuration = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;

/** İdman · video kartı: üstte 16:9 kapak ve ortada oynat düğmesi, altta başlık ve açıklama. */
export function VideoRow({ title, meta, soon, icon, thumbnail, durationSec, soonLabel, onPress }: VideoProps) {
  const { colors } = useTheme();
  return (
    <Card onPress={soon ? undefined : onPress} accessibilityLabel={`${title}, ${meta}`} style={styles.videoCard}>
      <View style={[styles.cover, { backgroundColor: colors['surface/sunken'], borderBottomColor: colors['border/subtle'] }]}>
        {thumbnail ? (
          <Image source={{ uri: thumbnail }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
        ) : (
          <View style={styles.watermark} pointerEvents="none">
            <Icon name={icon} size={160} rawColor={`${colors['text/primary']}0D`} />
          </View>
        )}
        <View
          style={[
            styles.play,
            soon
              ? { backgroundColor: colors['surface/raised'], borderColor: colors['border/subtle'], borderWidth: 1 }
              : { backgroundColor: colors['brand/primary'] },
          ]}>
          <Icon name="play-fill" size={32} color={soon ? 'text/tertiary' : 'brand/primary-on'} />
        </View>
        {soon && soonLabel ? (
          <View style={styles.coverTopLeft}>
            <Tag label={soonLabel} />
          </View>
        ) : null}
        {durationSec ? (
          <View style={[styles.duration, { backgroundColor: colors['surface/inverse'] }]}>
            <Text variant="label/s" color="text/inverse">
              {formatDuration(durationSec)}
            </Text>
          </View>
        ) : null}
      </View>
      <View style={styles.videoText}>
        <Text variant="title/m" numberOfLines={2}>
          {title}
        </Text>
        <Text variant="body/m" color="text/tertiary" numberOfLines={2}>
          {meta}
        </Text>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingLeft: 16, paddingRight: 12 },
  text: { flex: 1, gap: 4 },
  featureRow: { flexDirection: 'row', alignItems: 'center', gap: 20, paddingVertical: 16, paddingLeft: 24, paddingRight: 12 },
  // Görsel 300x720 (oran 0.417).
  featureArt: { width: 54, height: 130 },
  featureText: { flex: 1, gap: 6 },
  videoCard: { overflow: 'hidden' },
  cover: { aspectRatio: 16 / 9, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 1 },
  watermark: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'flex-end', justifyContent: 'center', paddingRight: 16 },
  play: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', paddingLeft: 4 },
  coverTopLeft: { position: 'absolute', top: 12, left: 12 },
  duration: { position: 'absolute', right: 12, bottom: 12, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 2 },
  videoText: { gap: 6, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 16 },
});
