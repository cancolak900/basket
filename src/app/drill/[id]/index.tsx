import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { CourtDiagram } from '@/components/cards/court-diagram';
import { Screen } from '@/components/layout/screen';
import { NavBar } from '@/components/navigation/nav-bar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { SectionHeader } from '@/components/ui/section-header';
import { StatBox } from '@/components/ui/stat-box';
import { Text } from '@/components/ui/text';
import { SHOOT_GAMES } from '@/data/idman';
import { drillTarget, findDrill, formatDuration, useDrillBest, type Drill } from '@/features/drills/drills';
import { usePortrait } from '@/features/play/use-orientation';

/** İdman oyunu girişi: kurallar ve kişisel rekor. */
export default function DrillIntroRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const d = findDrill(id);
  if (!d) return <Redirect href="/idman" />;
  return <DrillIntro d={d} />;
}

function DrillIntro({ d }: { d: Drill }) {
  const { t } = useTranslation();
  usePortrait();
  const best = useDrillBest(d.id);
  const rules = [...d.rules, t('drill.phoneRule')];
  const diagram = SHOOT_GAMES.find((g) => g.drillId === d.id)?.diagram;

  return (
    <Screen
      contentGap={24}
      header={<NavBar title={d.title} />}
      footer={<Button label={t('drill.start')} leadingIcon="play-fill" onPress={() => router.push({ pathname: '/drill/[id]/game', params: { id: d.id } })} />}>
      <View style={styles.intro}>
        <View style={styles.hero}>
          {diagram ? <CourtDiagram kind={diagram} width={136} /> : null}
          <View style={styles.heroText}>
            <Text variant="label/s" color="brand/primary">
              {t('drill.eyebrow')}
            </Text>
            <Text variant="title/l" accessibilityRole="header">
              {d.title}
            </Text>
          </View>
        </View>
        <Text variant="body/m" color="text/secondary">
          {d.body}
        </Text>
      </View>
      <View style={styles.section}>
        <SectionHeader title={t('drill.bestTitle')} />
        {best ? (
          <View style={styles.stats}>
            {d.kind === 'progress' ? (
              <>
                <StatBox label={t('drill.time')} value={formatDuration(best.timeMs)} />
                <StatBox label={t('drill.shots')} value={String(best.shots)} />
              </>
            ) : (
              <>
                <StatBox label={t('drill.baskets')} value={d.kind === 'fixed' ? `${best.made}/${drillTarget(d)}` : String(best.made)} />
                {d.kind === 'fixed' ? <StatBox label={t('drill.time')} value={formatDuration(best.timeMs)} /> : <StatBox label={t('drill.shots')} value={String(best.shots)} />}
              </>
            )}
          </View>
        ) : (
          <Card style={styles.empty}>
            <Text variant="body/m" color="text/secondary">
              {t('drill.noBest')}
            </Text>
          </Card>
        )}
      </View>
      <View style={styles.section}>
        <SectionHeader title={t('drill.rulesTitle')} />
        {rules.map((r, i) => (
          <View key={r} style={styles.rule}>
            <Text variant="numeric" color="brand/primary" style={styles.ruleNo}>
              {i + 1}
            </Text>
            <Text variant="body/m" style={styles.flex}>
              {r}
            </Text>
          </View>
        ))}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  intro: { gap: 16 },
  hero: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  heroText: { flex: 1, gap: 4 },
  section: { gap: 8 },
  stats: { flexDirection: 'row', gap: 8 },
  empty: { padding: 16 },
  rule: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 4 },
  ruleNo: { width: 20 },
});
