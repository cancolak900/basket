import { useCameraPermissions } from 'expo-camera';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, StyleSheet, View } from 'react-native';

import { Icon, type IconName } from '@/components/icon/icon';
import { Screen } from '@/components/layout/screen';
import { NavBar } from '@/components/navigation/nav-bar';
import { Button } from '@/components/ui/button';
import { HeroIcon } from '@/components/ui/hero-icon';
import { Text } from '@/components/ui/text';
import { usePortrait } from '@/features/play/use-orientation';

/** B5 · Kamera izni gerekçesi. İzin varsa doğrudan taramaya geçer. Reddedildiyse ayarlara yönlendirir (F5). */
export default function CameraPermission() {
  const { t } = useTranslation();
  usePortrait();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [permission, request] = useCameraPermissions();
  const next = () => router.replace({ pathname: '/play/scan', params: { id } });

  useEffect(() => {
    if (permission?.granted) next();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [permission?.granted]);

  const denied = permission && !permission.granted && !permission.canAskAgain;
  const points: [IconName, string][] = [
    ['shield-check', t('setup.permissionP1')],
    ['eye-off', t('setup.permissionP2')],
    ['video', t('setup.permissionP3')],
  ];

  return (
    <Screen
      gutter={24}
      contentGap={24}
      header={<NavBar backIcon="close" bare onBack={() => router.back()} />}
      footer={
        denied ? (
          <>
            <Button label={t('setup.openSettings')} onPress={() => void Linking.openSettings()} />
            <Button kind="text" label={t('common.back')} style={styles.center} onPress={() => router.back()} />
          </>
        ) : (
          <>
            <Button label={t('setup.openCamera')} onPress={() => void request()} />
            <Button kind="text" label={t('setup.notNow')} style={styles.center} onPress={() => router.back()} />
          </>
        )
      }>
      <HeroIcon icon="camera" tone={denied ? 'error' : 'brand'} />
      <Text variant="title/l" accessibilityRole="header">
        {denied ? t('setup.deniedTitle') : t('setup.permissionTitle')}
      </Text>
      <Text variant="body/m" color="text/secondary">
        {denied ? t('setup.deniedBody') : t('setup.permissionBody')}
      </Text>
      {!denied ? (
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
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { alignSelf: 'center' },
  points: { gap: 12 },
  point: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
