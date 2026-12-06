import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Logo } from '@/components/brand/logo';
import { Button } from '@/components/ui/button';
import { visionTestEnabled } from '@/features/vision/flags';
import { Checkbox } from '@/components/ui/checkbox';
import { SocialButton } from '@/components/ui/social-button';
import { Text } from '@/components/ui/text';
import { LEGAL_LINKS } from '@/constants/links';
import { signInWithProvider } from '@/features/auth/auth-service';
import { useSession } from '@/features/auth/session-store';
import { isSupabaseConfigured } from '@/lib/supabase';
import { useTheme } from '@/theme/theme-provider';

/** A3 · Giriş seçenekleri: Apple / Google / E-posta + aydınlatma onayı (docs/08 §4.1). */
export default function SignIn() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const mockNeedsProfile = useSession((s) => s.mockNeedsProfile);
  const refresh = useSession((s) => s.refresh);
  const [consent, setConsent] = useState(false);
  const [showConsentError, setShowConsentError] = useState(false);
  const [loading, setLoading] = useState<'apple' | 'google' | null>(null);

  const requireConsent = () => {
    if (consent) return true;
    setShowConsentError(true);
    return false;
  };

  const provider = async (p: 'apple' | 'google') => {
    if (!requireConsent()) return;
    setLoading(p);
    try {
      const res = await signInWithProvider(p);
      if (res.error === 'cancelled') return;
      if (res.error) {
        Alert.alert(t('auth.providerUnavailableTitle'), t('auth.providerUnavailable'));
        return;
      }
      if (!isSupabaseConfigured) {
        mockNeedsProfile();
        router.replace('/profile-setup');
        return;
      }
      // Profil yoksa A8, varsa ana ekran.
      const status = await refresh();
      router.replace(status === 'needsProfile' ? '/profile-setup' : '/');
    } finally {
      setLoading(null);
    }
  };

  return (
    <View style={[styles.flex, { backgroundColor: colors['surface/base'], paddingTop: insets.top + 72, paddingBottom: Math.max(insets.bottom, 16) }]}>
      <View style={styles.head}>
        <Logo height={40} />
        <Text variant="display" accessibilityRole="header">
          {t('auth.welcomeTitle')}
        </Text>
        <Text variant="body/m" color="text/secondary">
          {t('auth.welcomeBody')}
        </Text>
      </View>

      <View style={styles.actions}>
        <SocialButton provider="apple" label={t('auth.continueWithApple')} loading={loading === 'apple'} onPress={() => provider('apple')} />
        <SocialButton provider="google" label={t('auth.continueWithGoogle')} loading={loading === 'google'} onPress={() => provider('google')} />
        <SocialButton provider="email" label={t('auth.continueWithEmail')} onPress={() => requireConsent() && router.push('/email-sign-up')} />

        <Checkbox
          checked={consent}
          onChange={(v) => {
            setConsent(v);
            if (v) setShowConsentError(false);
          }}
          accessibilityLabel={t('auth.consentA11y')}>
          <Text variant="body/s" color="text/secondary">
            <Text
              variant="body/s"
              color="text/primary"
              accessibilityRole="link"
              style={styles.link}
              onPress={() => WebBrowser.openBrowserAsync(LEGAL_LINKS.aydinlatma)}>
              {t('auth.consentLink')}
            </Text>
            {t('auth.consentSuffix')}
          </Text>
        </Checkbox>
        {showConsentError ? (
          <Text variant="body/s" color="game/invalid" accessibilityLiveRegion="polite">
            {t('auth.consentRequired')}
          </Text>
        ) : null}

        <Button kind="text" label={t('auth.haveAccount')} onPress={() => router.push('/email-sign-in')} style={styles.center} />
        {visionTestEnabled ? <Button kind="text" label="Görüntü işleme testi" onPress={() => router.push('/dev/vision')} style={styles.center} /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, paddingHorizontal: 16, justifyContent: 'space-between' },
  head: { gap: 16, paddingHorizontal: 8 },
  actions: { gap: 12 },
  center: { alignSelf: 'center' },
  link: { textDecorationLine: 'underline' },
});
