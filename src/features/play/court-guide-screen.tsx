import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, View } from 'react-native';

import { CourtBackdrop, courtArt, type CourtLight } from '@/components/cards/court-art';
import { Icon, type IconName } from '@/components/icon/icon';
import { NavBar } from '@/components/navigation/nav-bar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { IconTile } from '@/components/ui/icon-tile';
import { SectionHeader } from '@/components/ui/section-header';
import { SegmentControl } from '@/components/ui/segment-control';
import { Text } from '@/components/ui/text';
import { useTheme } from '@/theme/theme-provider';
import { fonts } from '@/theme/typography';

type Step = { title: string; body: string };
type Tip = { icon: IconName; body: string };

/** Saha rehberi: gece ya da gündüz oynarken kamera kurulumu, dikkat edilecekler ve kontrol listesi. */
export function CourtGuideScreen({ initialLight }: { initialLight: CourtLight }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [light, setLight] = useState<CourtLight>(initialLight);
  const art = courtArt[light];
  const base = `courtGuide.modes.${light}` as const;
  const steps = t(`${base}.steps`, { returnObjects: true }) as Step[];
  const tips = t(`${base}.tips`, { returnObjects: true }) as Tip[];

  return (
    <View style={[styles.flex, { backgroundColor: colors['surface/base'] }]}>
      <NavBar title={t('courtGuide.title')} />
      <ScrollView contentContainerStyle={styles.content}>
        <SegmentControl
          options={[
            { value: 'night', label: t('courtGuide.night') },
            { value: 'day', label: t('courtGuide.day') },
          ]}
          value={light}
          onChange={setLight}
        />

        <View style={styles.gap12}>
          <View style={styles.hero} accessible accessibilityRole="header" accessibilityLabel={`${t(`${base}.eyebrow`)}: ${t(`${base}.heading`)}`}>
            <CourtBackdrop light={light} />
            <View style={styles.heroIcon}>
              <Icon name={art.icon} size={24} rawColor={art.text} />
            </View>
            <Text variant="label/s" style={{ color: art.eyebrow }}>
              {t(`${base}.eyebrow`)}
            </Text>
            <Text variant="title/l" style={{ color: art.text }}>
              {t(`${base}.heading`)}
            </Text>
          </View>
          <Text variant="body/m" color="text/secondary" style={styles.intro}>
            {t(`${base}.intro`)}
          </Text>
        </View>

        <View style={styles.gap12}>
          <SectionHeader title={t('courtGuide.setupTitle')} />
          <Card style={styles.list}>
            {steps.map((s, i) => (
              <View key={s.title} style={[styles.step, i > 0 && { borderTopWidth: 1, borderTopColor: colors['border/subtle'] }]}>
                <View style={styles.stepNo}>
                  <Text variant="title/l" color="brand/primary" style={styles.stepNoText}>
                    {String(i + 1).padStart(2, '0')}
                  </Text>
                </View>
                <View style={styles.stepText}>
                  <Text variant="title/s">{s.title}</Text>
                  <Text variant="body/m" color="text/tertiary">
                    {s.body}
                  </Text>
                </View>
              </View>
            ))}
          </Card>
        </View>

        <View style={styles.gap12}>
          <SectionHeader title={t('courtGuide.watchTitle')} />
          <View style={styles.gap8}>
            {tips.map((tip) => (
              <Card key={tip.body} kind="row" style={styles.tip}>
                <IconTile icon={tip.icon} tone="brand" />
                <Text variant="body/m" style={styles.flex}>
                  {tip.body}
                </Text>
              </Card>
            ))}
          </View>
        </View>

        {/* Mod değişince liste sıfırlanır. */}
        <Checklist key={light} items={t(`${base}.checks`, { returnObjects: true }) as string[]} />

        <Button label={t('courtGuide.cta')} trailingIcon="arrow-right" onPress={() => router.push('/catalog')} />
      </ScrollView>
    </View>
  );
}

function Checklist({ items }: { items: string[] }) {
  const { t } = useTranslation();
  const [done, setDone] = useState<boolean[]>(() => items.map(() => false));
  const count = done.filter(Boolean).length;
  const all = count === items.length;
  return (
    <View style={styles.gap12}>
      <SectionHeader title={t('courtGuide.checkTitle')} />
      <Card style={styles.checks}>
        {items.map((label, i) => (
          <Checkbox key={label} checked={done[i]} accessibilityLabel={label} onChange={(v) => setDone((d) => d.map((x, j) => (j === i ? v : x)))}>
            <Text variant="body/m">{label}</Text>
          </Checkbox>
        ))}
        <View style={styles.checkFoot}>
          {all ? <Icon name="check-circle" size={18} color="state/success" /> : null}
          <Text variant="label/s" color={all ? 'state/success' : 'text/tertiary'}>
            {all ? t('courtGuide.checkDone') : t('courtGuide.checkProgress', { done: count, total: items.length })}
          </Text>
        </View>
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 16, paddingBottom: 40, gap: 28 },
  gap8: { gap: 8 },
  gap12: { gap: 12 },
  hero: { height: 196, borderRadius: 4, overflow: 'hidden', padding: 16, justifyContent: 'flex-end', gap: 2 },
  heroIcon: { position: 'absolute', top: 16, left: 16 },
  intro: { paddingHorizontal: 4 },
  list: { paddingHorizontal: 16 },
  step: { flexDirection: 'row', gap: 14, paddingVertical: 16 },
  stepNo: { width: 34, alignItems: 'center' },
  stepNoText: { fontFamily: fonts.barlowExtraBold, fontSize: 30, lineHeight: 30, letterSpacing: 0, marginTop: -2 },
  stepText: { flex: 1, gap: 4 },
  tip: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  checks: { padding: 16, gap: 4 },
  checkFoot: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: 8 },
});
