import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon, type IconName } from '@/components/icon/icon';
import { Screen } from '@/components/layout/screen';
import { NavBar } from '@/components/navigation/nav-bar';
import { Button } from '@/components/ui/button';
import { HeroIcon } from '@/components/ui/hero-icon';
import { IconTile } from '@/components/ui/icon-tile';
import { SectionHeader } from '@/components/ui/section-header';
import { Text } from '@/components/ui/text';
import { useTheme } from '@/theme/theme-provider';

type Mode = 'video' | 'live';

/** Form analizi girişi: mod seçimi (video / canlı) ve çekim kurulumu. */
export default function FormIntro() {
  const { t } = useTranslation();
  const [mode, setMode] = useState<Mode>('video');
  const modes: { value: Mode; icon: IconName; title: string; sub: string }[] = [
    { value: 'video', icon: 'video', title: t('form.modeVideo'), sub: t('form.modeVideoSub') },
    { value: 'live', icon: 'eye', title: t('form.modeLive'), sub: t('form.modeLiveSub') },
  ];
  const tips = [t('form.setup1'), t('form.setup2'), t('form.setup3'), t('form.setup4')];

  return (
    <Screen
      gutter={16}
      contentGap={24}
      header={<NavBar title={t('form.title')} />}
      footer={<Button label={t('form.start')} leadingIcon="camera" onPress={() => router.push({ pathname: '/form/capture', params: { mode } })} />}>
      <View style={styles.intro}>
        <HeroIcon icon="camera" />
        <Text variant="title/l" accessibilityRole="header">
          {t('form.introTitle')}
        </Text>
        <Text variant="body/m" color="text/secondary">
          {t('form.introBody')}
        </Text>
      </View>
      <View style={styles.section}>
        <SectionHeader title={t('form.modeTitle')} />
        <View accessibilityRole="radiogroup" style={styles.section}>
          {modes.map((m) => (
            <ModeOption key={m.value} {...m} selected={mode === m.value} onPress={() => setMode(m.value)} />
          ))}
        </View>
      </View>
      <View style={styles.section}>
        <SectionHeader title={t('form.setupTitle')} />
        {tips.map((tip, i) => (
          <View key={tip} style={styles.tip}>
            <Text variant="numeric" color="brand/primary" style={styles.tipNo}>
              {i + 1}
            </Text>
            <Text variant="body/m" style={styles.flex}>
              {tip}
            </Text>
          </View>
        ))}
      </View>
    </Screen>
  );
}

function ModeOption({ icon, title, sub, selected, onPress }: { icon: IconName; title: string; sub: string; selected: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={`${title}, ${sub}`}
      onPress={onPress}
      style={[
        styles.option,
        {
          backgroundColor: selected ? colors['brand/primary-subtle'] : colors['surface/raised'],
          borderColor: selected ? colors['brand/primary'] : colors['border/subtle'],
        },
      ]}>
      <IconTile icon={icon} tone={selected ? 'brand' : 'neutral'} />
      <View style={styles.flex}>
        <Text variant="body/l">{title}</Text>
        <Text variant="body/s" color="text/tertiary">
          {sub}
        </Text>
      </View>
      <Icon name={selected ? 'check-circle' : 'circle'} size={24} color={selected ? 'text/primary' : 'text/tertiary'} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  intro: { gap: 16 },
  section: { gap: 8 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderWidth: 1.5, borderRadius: 4 },
  tip: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 4 },
  tipNo: { width: 20 },
});
