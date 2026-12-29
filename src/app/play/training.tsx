import { router, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Icon, type IconName } from '@/components/icon/icon';
import { Screen } from '@/components/layout/screen';
import { NavBar } from '@/components/navigation/nav-bar';
import { Button } from '@/components/ui/button';
import { HeroIcon } from '@/components/ui/hero-icon';
import { Text } from '@/components/ui/text';
import { usePortrait } from '@/features/play/use-orientation';

/** B14 · Antrenman modu bilgilendirmesi: reason=lines (çizgi yok) | offline (internet yok). */
export default function Training() {
  const { t } = useTranslation();
  usePortrait();
  const { id, reason = 'lines' } = useLocalSearchParams<{ id: string; reason?: 'lines' | 'offline' }>();
  const offline = reason === 'offline';
  const points: [IconName, string][] = [
    ['check-circle', t('training.p1')],
    [offline ? 'info' : 'warning', offline ? t('training.p2Offline') : t('training.p2')],
    [offline ? 'refresh' : 'target', offline ? t('training.p3Offline') : t('training.p3')],
  ];

  return (
    <Screen
      gutter={24}
      contentGap={24}
      header={<NavBar backIcon="close" bare onBack={() => router.dismissAll()} />}
      footer={
        <>
          <Button label={t('training.continue')} onPress={() => router.replace({ pathname: '/play/placement', params: { id, training: '1' } })} />
          <Button
            kind="text"
            label={offline ? t('training.retry') : t('training.rescan')}
            style={styles.center}
            onPress={() => router.replace({ pathname: '/play/scan', params: { id } })}
          />
        </>
      }>
      <HeroIcon icon={offline ? 'wifi-off' : 'target'} />
      <Text variant="title/l" accessibilityRole="header">
        {t('training.title')}
      </Text>
      <Text variant="body/m" color="text/secondary">
        {offline ? t('training.offlineBody') : t('training.linesBody')}
      </Text>
      <View style={styles.points}>
        {points.map(([icon, text]) => (
          <View key={text} style={styles.point}>
            <Icon name={icon} size={22} color="text/primary" />
            <Text variant="body/m" style={styles.flex}>
              {text}
            </Text>
          </View>
        ))}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { alignSelf: 'center' },
  points: { gap: 12 },
  point: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
