import Constants from 'expo-constants';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useTranslation } from 'react-i18next';
import { Alert, StyleSheet, View } from 'react-native';

import { SettingsRow } from '@/components/cards/list-rows';
import { Screen } from '@/components/layout/screen';
import { NavBar } from '@/components/navigation/nav-bar';
import { SectionHeader } from '@/components/ui/section-header';
import { SegmentControl } from '@/components/ui/segment-control';
import { Text } from '@/components/ui/text';
import { visionTestEnabled } from '@/features/vision/flags';
import { useSession } from '@/features/auth/session-store';
import { usePremium } from '@/features/premium/premium-store';
import { useSettings, useSettingsLoad } from '@/features/settings/settings-store';
import { useTheme, type SchemePreference } from '@/theme/theme-provider';

// TODO(karar): yardım ve yasal metinlerin gerçek adresleri.
const LINKS = { help: 'https://basket.app/yardim', privacy: 'https://basket.app/gizlilik', kvkk: 'https://basket.app/kvkk' };

/** E6 · Ayarlar. "Tema" satırı Figma'da yok: Sistem/Açık/Koyu tercihi (koyu mod). */
export default function Settings() {
  const { t } = useTranslation();
  const { preference, setPreference } = useTheme();
  const privateProfile = useSettings((s) => s.privateProfile);
  useSettingsLoad();
  const signOut = useSession((s) => s.signOut);
  const isPremium = usePremium((s) => s.isPremium);
  const open = (url: string) => void WebBrowser.openBrowserAsync(url);

  return (
    <Screen header={<NavBar title={t('settings.title')} />} contentGap={24}>
      <Group title={t('settings.account')}>
        <SettingsRow icon="user" label={t('settings.editProfile')} onPress={() => router.push('/settings/edit')} />
        <SettingsRow icon="crown" label={t('settings.subscription')} value={isPremium ? t('settings.premium') : undefined}
          onPress={() => (isPremium ? router.push('/settings/subscription') : router.push({ pathname: '/premium', params: { reason: 'settings' } }))} />
      </Group>
      <Group title={t('settings.preferences')}>
        <SettingsRow icon="bell" label={t('settings.notifications')} onPress={() => router.push('/settings/notifications')} />
        <SettingsRow
          icon="lock"
          label={t('settings.privacy')}
          value={privateProfile ? t('settings.privateProfile') : t('settings.publicProfile')}
          onPress={() => router.push('/settings/privacy')}
        />
      </Group>
      <Group title={t('settings.appearance')}>
        <Text variant="label/s" color="text/secondary">
          {t('settings.theme')}
        </Text>
        <SegmentControl<SchemePreference>
          value={preference}
          onChange={setPreference}
          options={[
            { value: 'system', label: t('settings.themeSystem') },
            { value: 'light', label: t('settings.themeLight') },
            { value: 'dark', label: t('settings.themeDark') },
          ]}
        />
      </Group>
      <Group title={t('settings.support')}>
        <SettingsRow icon="help" label={t('settings.help')} onPress={() => open(LINKS.help)} />
        <SettingsRow icon="shield-check" label={t('settings.privacyPolicy')} onPress={() => open(LINKS.privacy)} />
        <SettingsRow icon="document" label={t('settings.kvkk')} onPress={() => open(LINKS.kvkk)} />
      </Group>
      <View style={styles.gap8}>
        <SettingsRow
          icon="logout"
          label={t('settings.signOut')}
          chevron={false}
          onPress={() =>
            Alert.alert(t('settings.signOut'), undefined, [
              { text: t('settings.cancel'), style: 'cancel' },
              { text: t('settings.signOut'), style: 'destructive', onPress: signOut },
            ])
          }
        />
        <SettingsRow icon="delete" label={t('settings.deleteAccount')} destructive onPress={() => router.push('/settings/delete')} />
      </View>
      {__DEV__ ? <SettingsRow icon="settings" label={t('system.devTitle')} onPress={() => router.push('/dev/states')} /> : null}
      {visionTestEnabled ? <SettingsRow icon="settings" label="Görüntü işleme testi" onPress={() => router.push('/dev/vision')} /> : null}
      <Text variant="body/s" color="text/tertiary" style={styles.center}>
        {t('settings.version', { version: Constants.expoConfig?.version ?? '1.0.0' })}
      </Text>
    </Screen>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.gap8}>
      <SectionHeader title={title} />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  gap8: { gap: 8 },
  center: { textAlign: 'center' },
});
