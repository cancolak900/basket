import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CourtMap } from '@/components/court/court-map';
import { Icon, type IconName } from '@/components/icon/icon';
import { NavBar } from '@/components/navigation/nav-bar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ResultZoneRow } from '@/components/ui/result-zone-row';
import { SectionHeader } from '@/components/ui/section-header';
import { Tag } from '@/components/ui/tag';
import { Text } from '@/components/ui/text';
import { findAnyPlayable as findPlayable } from '@/features/custom/custom-store';
import { MOCK_PLAYER } from '@/data/mock-player';
import { zoneLabel, type ZoneCode } from '@/data/zones';
import { useAttempt, type Attempt, type SaveState } from '@/features/game/attempt-store';
import { useSubmitAttempt, type SaveResult } from '@/features/game/use-submit-attempt';
import { usePortrait } from '@/features/play/use-orientation';
import { isSupabaseConfigured } from '@/lib/supabase';
import { useTheme } from '@/theme/theme-provider';

// Derin bağlantıyla doğrudan açılırsa (geliştirme) gösterilecek örnek deneme.
const FALLBACK: Attempt = {
  id: '00000000-0000-4000-8000-000000000000',
  playableId: 'kose-uzmani',
  score: 24,
  max: 30,
  made: 8,
  shots: 10,
  invalid: 1,
  zones: [
    { zone: 'SOL_KOSE_3', made: 4, attempts: 5 },
    { zone: 'SAG_KOSE_3', made: 4, attempts: 5 },
  ],
  training: false,
  events: [],
  startedAt: '2026-11-21T18:00:00.000Z',
  completedAt: '2026-11-21T18:05:00.000Z',
};

/** B12 · Sonuç. ?state= ile kaydetme durumu zorlanabilir (geliştirme / derin bağlantı). */
export default function Result() {
  const { t } = useTranslation();
  usePortrait();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id: string; state?: SaveState }>();
  const a = useAttempt((s) => s.last) ?? FALLBACK;
  const p = findPlayable(a.playableId);
  const { save, personalBest, rankUp } = useSubmitAttempt(a, params.state);
  // Sahte modda Figma örneği; gerçekte sunucunun döndürdüğü şehir sırası.
  const rankCard = isSupabaseConfigured ? rankUp : { city: MOCK_PLAYER.city, rank: MOCK_PLAYER.cityRank, up: 5 };

  if (!p) return <Redirect href="/" />;
  const isC = p.type === 'CHALLENGE';
  const pct = a.shots ? Math.round((a.made / a.shots) * 100) : 0;
  const status: Record<SaveResult, { icon: IconName; color: 'text/tertiary' | 'state/success' | 'game/invalid' | 'text/secondary'; text: string }> = {
    saving: { icon: 'loader', color: 'text/tertiary', text: t('result.saving') },
    saved: { icon: 'check-circle', color: 'state/success', text: t('result.saved') },
    pendingConnection: { icon: 'wifi-off', color: 'game/invalid', text: t('result.pending') },
    underReview: { icon: 'search', color: 'text/secondary', text: t('result.review') },
    training: { icon: 'info', color: 'text/secondary', text: t('result.training') },
    failed: { icon: 'warning', color: 'game/invalid', text: t('result.failed') },
  };
  const st = status[save];
  const doneZones = Object.fromEntries(a.zones.map((z) => [z.zone, 'done' as const])) as Partial<Record<ZoneCode, 'done'>>;

  return (
    <View style={[styles.flex, { backgroundColor: colors['surface/base'] }]}>
      <NavBar title={t('result.title')} backIcon="close" onBack={() => router.dismissAll()} />
      {save === 'pendingConnection' ? (
        <View style={[styles.banner, { backgroundColor: colors['surface/inverse'] }]}>
          <Icon name="wifi-off" size={18} color="text/inverse" />
          <Text variant="body/s" color="text/inverse">
            {t('result.offline')}
          </Text>
        </View>
      ) : null}
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.gap6}>
          <View style={styles.row}>
            {save === 'underReview' ? (
              <Tag kind="brand" icon="search" label={t('result.underReview')} />
            ) : save === 'training' ? (
              <Tag icon="target" label={t('result.trainingTag')} />
            ) : personalBest && save === 'saved' ? (
              <Tag kind="brand" icon="trophy" label={t('result.newRecord')} />
            ) : null}
            <Tag label={p.name} />
          </View>
          <View style={styles.baseline}>
            <Text variant="hud/score">{String(a.score)}</Text>
            {a.max ? <Text variant="title/l" color="text/tertiary">{`/${a.max}`}</Text> : null}
          </View>
          <Text variant="body/m" color="text/secondary">
            {isC ? t('result.summary', { shots: a.shots, made: a.made, pct }) : t('result.summaryTime', { shots: a.shots, made: a.made })}
          </Text>
        </View>

        {save === 'saved' && rankCard ? (
          <View style={styles.rank}>
            <Icon name="trophy" size={32} color="text/primary" />
            <View style={styles.flex}>
              <Text variant="title/s">{t('result.rankUp', { city: rankCard.city, rank: rankCard.rank })}</Text>
              <Text variant="body/s" color="state/success">
                {rankCard.up ? t('result.rankUpDetail', { n: rankCard.up }) : t('result.rankNew')}
              </Text>
            </View>
          </View>
        ) : null}

        <Card kind="row" style={styles.court}>
          <CourtMap states={doneZones} fallback="off" />
        </Card>

        <View style={styles.gap8}>
          <SectionHeader title={t('result.breakdown')} />
          {a.zones.map((z) => (
            <ResultZoneRow key={z.zone} zone={zoneLabel(z.zone)} made={z.made} attempts={z.attempts} />
          ))}
        </View>

        <View style={styles.status} accessibilityLiveRegion="polite">
          <Icon name={st.icon} size={16} color={st.color} />
          <Text variant="body/s" color={st.color === 'state/success' ? 'text/tertiary' : st.color} style={styles.flex}>
            {st.text}
          </Text>
        </View>
      </ScrollView>
      <View style={[styles.actions, { backgroundColor: colors['surface/raised'], borderTopColor: colors['border/subtle'], paddingBottom: Math.max(insets.bottom, 12) }]}>
        <Button label={t('result.playAgain')} leadingIcon="play-fill" onPress={() => router.replace({ pathname: '/play/verify', params: a.training ? { id: p.id, training: '1' } : { id: p.id } })} />
        <View style={styles.row}>
          {save !== 'training' ? <Button kind="outline" label={t('result.sendDuel')} leadingIcon="sword" fill onPress={() => router.push({ pathname: '/duel/send', params: { challenge: p.id } })} /> : null}
          <Button kind="outline" label={t('common.share')} leadingIcon="share" fill onPress={() => router.push({ pathname: '/play/share', params: { id: p.id } })} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 16, gap: 20, paddingBottom: 24 },
  gap6: { gap: 6 },
  gap8: { gap: 8 },
  row: { flexDirection: 'row', gap: 12 },
  baseline: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  rank: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  court: { alignItems: 'center', paddingVertical: 10 },
  status: { flexDirection: 'row', gap: 6, alignItems: 'flex-start' },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 10 },
  actions: { paddingHorizontal: 16, paddingTop: 12, gap: 12, borderTopWidth: 1 },
});
