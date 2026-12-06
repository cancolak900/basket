import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, View } from 'react-native';

import { FormAnalysisRow, IdmanRow, VideoRow } from '@/components/cards/idman-rows';
import { TopBar } from '@/components/navigation/top-bar';
import { SectionHeader } from '@/components/ui/section-header';
import { SegmentControl } from '@/components/ui/segment-control';
import {
  CONDITIONING_GROUPS,
  DRIBBLING_VIDEOS,
  IDMAN_TABS,
  SHOOT_FORM_VIDEOS,
  SHOOT_GAMES,
  type IdmanTab,
  type VideoGroup,
} from '@/data/idman';
import { useTheme } from '@/theme/theme-provider';

/** İdman sekmesi: Şut (form analizi, geliştirici oyunlar, şut formu videoları), Dribbling, Dayanıklılık. */
export default function Idman() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ tab?: string }>();
  const linked = IDMAN_TABS.includes(params.tab as IdmanTab) ? (params.tab as IdmanTab) : undefined;
  const [tab, setTab] = useState<IdmanTab>(linked ?? 'shoot');
  // Bağlantıyla gelen alt sekme (ör. /idman?tab=dribbling); parametre değişince sekme de değişir.
  const [seenLink, setSeenLink] = useState(linked);
  if (linked !== seenLink) {
    setSeenLink(linked);
    if (linked) setTab(linked);
  }

  return (
    <View style={[styles.flex, { backgroundColor: colors['surface/base'] }]}>
      <TopBar title={t('idman.title')} />
      <View style={styles.segment}>
        <SegmentControl value={tab} onChange={setTab} options={IDMAN_TABS.map((v) => ({ value: v, label: t(`idman.tabs.${v}`) }))} />
      </View>
      <ScrollView key={tab} contentContainerStyle={styles.content}>
        {tab === 'shoot' ? <ShootTab /> : null}
        {tab === 'dribbling' ? <Videos group={DRIBBLING_VIDEOS} /> : null}
        {tab === 'conditioning' ? CONDITIONING_GROUPS.map((g) => <Videos key={g.id} group={g} />) : null}
      </ScrollView>
    </View>
  );
}

function ShootTab() {
  const { t } = useTranslation();
  return (
    <>
      <View style={styles.section}>
        <SectionHeader title={t('idman.formTitle')} />
        <FormAnalysisRow title={t('idman.formCard')} meta={t('idman.formDesc')} onPress={() => router.push('/form')} />
      </View>
      <View style={styles.section}>
        <SectionHeader title={t('idman.gamesTitle')} />
        {SHOOT_GAMES.map((g) => (
          <IdmanRow
            key={g.id}
            title={g.title}
            meta={g.description}
            icon={g.icon}
            diagram={g.diagram}
            tone={g.drillId ? 'lime' : 'neutral'}
            soonLabel={g.drillId ? undefined : t('idman.soon')}
            onPress={g.drillId ? () => router.push({ pathname: '/drill/[id]', params: { id: g.drillId! } }) : undefined}
          />
        ))}
      </View>
      <Videos group={SHOOT_FORM_VIDEOS} />
    </>
  );
}

function Videos({ group }: { group: VideoGroup }) {
  const { t } = useTranslation();
  return (
    <View style={styles.section}>
      <SectionHeader title={group.title} />
      <View style={styles.list}>
        {group.videos.length ? null : (
          <VideoRow title={t('idman.noVideosTitle')} meta={t('idman.noVideosBody')} icon={group.icon} soon />
        )}
        {group.videos.map((v) => (
          <VideoRow
            key={v.id}
            title={v.title}
            meta={v.description}
            icon={group.icon}
            thumbnail={v.thumbnail}
            durationSec={v.durationSec}
            soon={!v.uri}
            soonLabel={t('idman.videoSoon')}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  segment: { paddingHorizontal: 16, paddingTop: 16 },
  content: { padding: 16, gap: 24, paddingBottom: 32 },
  section: { gap: 8 },
  list: { gap: 12 },
});
