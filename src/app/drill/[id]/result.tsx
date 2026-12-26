import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Screen } from '@/components/layout/screen';
import { NavBar } from '@/components/navigation/nav-bar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { StatBox } from '@/components/ui/stat-box';
import { Tag } from '@/components/ui/tag';
import { Text } from '@/components/ui/text';
import { drillTarget, findDrill, formatDuration, useDrillRecords } from '@/features/drills/drills';
import { usePortrait } from '@/features/play/use-orientation';
import { ShotAnalysis } from '@/features/vision/shot-analysis';
import { visionTestEnabled } from '@/features/vision/flags';

/** İdman oyunu sonucu: ana değer (süre ya da basket), sayaçlar ve kişisel rekor. */
export default function DrillResult() {
  const { t } = useTranslation();
  usePortrait();
  const { id } = useLocalSearchParams<{ id: string }>();
  const d = findDrill(id);
  const last = useDrillRecords((s) => s.last);
  if (!d) return <Redirect href="/idman" />;
  if (!last || last.drillId !== d.id) return <Redirect href={{ pathname: '/drill/[id]', params: { id: d.id } }} />;

  const accuracy = Math.round((last.made / Math.max(last.shots, 1)) * 100);
  const byTime = d.kind === 'progress';
  const main = byTime ? formatDuration(last.timeMs) : d.kind === 'fixed' ? `${last.made}/${drillTarget(d)}` : String(last.made);
  const prev = last.previous;

  return (
    <Screen
      contentGap={24}
      header={<NavBar backIcon="close" title={t('drill.resultTitle')} onBack={() => router.dismissTo({ pathname: '/drill/[id]', params: { id: d.id } })} />}
      footer={
        <>
          <Button label={t('drill.again')} leadingIcon="refresh" onPress={() => router.replace({ pathname: '/drill/[id]/game', params: { id: d.id } })} />
          <Button kind="text" label={t('drill.done')} style={styles.center} onPress={() => router.dismissAll()} />
        </>
      }>
      <Card style={styles.hero}>
        <Text variant="label/s" color="text/secondary">
          {d.title}
        </Text>
        {last.record ? <Tag kind="brand" icon="trophy" label={t('drill.newRecord')} /> : null}
        <Text variant="label/xs" color="text/tertiary">
          {byTime ? t('drill.time') : t('drill.baskets')}
        </Text>
        <Text variant="hud/score" color={last.record ? 'state/success' : 'text/primary'}>
          {main}
        </Text>
      </Card>
      <View style={styles.stats}>
        {byTime ? null : <StatBox label={t('drill.time')} value={formatDuration(last.timeMs)} />}
        <StatBox label={t('drill.shots')} value={String(last.shots)} />
        <StatBox label={t('drill.accuracy')} value={`%${accuracy}`} />
      </View>
      {prev ? (
        <Text variant="body/m" color="text/secondary">
          {byTime
            ? t('drill.previousTime', { time: formatDuration(prev.timeMs), shots: prev.shots })
            : t('drill.previousMakes', { made: prev.made, detail: d.kind === 'timed' ? t('drill.shotsCount', { count: prev.shots }) : formatDuration(prev.timeMs) })}
        </Text>
      ) : null}
      {visionTestEnabled ? <ShotAnalysis /> : null}
      <Text variant="body/s" color="text/tertiary">
        {t('drill.mockNote')}
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { alignSelf: 'center' },
  hero: { padding: 16, gap: 4, alignItems: 'flex-start' },
  stats: { flexDirection: 'row', gap: 8 },
});
