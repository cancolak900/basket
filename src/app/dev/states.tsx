import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Screen } from '@/components/layout/screen';
import { NavBar } from '@/components/navigation/nav-bar';
import { Button } from '@/components/ui/button';
import { ToggleRow } from '@/components/ui/toggle';
import { isAgeBlocked, useSession } from '@/features/auth/session-store';
import { usePremium } from '@/features/premium/premium-store';
import { useSystem } from '@/features/system/system-store';

/** Yalnızca geliştirme: F durumlarını (premium, çevrimdışı, güncelleme, boş listeler, hata) elle açıp kapatmak. */
export default function DevStates() {
  const { t } = useTranslation();
  const sys = useSystem();
  const session = useSession();
  const { isPremium, setPremium } = usePremium();
  const [crash, setCrash] = useState(false);
  // Simülatörden derin bağlantıyla: /dev/states?online=0&empty=1&premium=1&update=1&notif=0
  const q = useLocalSearchParams<{ online?: string; empty?: string; premium?: string; update?: string; notif?: string }>();
  useEffect(() => {
    const b = (v?: string) => (v == null ? undefined : v === '1');
    const patch = { online: b(q.online), demoEmpty: b(q.empty), updateRequired: b(q.update), notificationsAsked: b(q.notif) };
    useSystem.getState().set(Object.fromEntries(Object.entries(patch).filter(([, v]) => v != null)));
    if (q.premium != null) usePremium.getState().setPremium(q.premium === '1');
  }, [q.online, q.empty, q.premium, q.update, q.notif]);
  if (!__DEV__) return <Redirect href="/" />;
  if (crash) throw new Error('dev: F5 hata ekranı denemesi');

  return (
    <Screen header={<NavBar title={t('system.devTitle')} />} contentGap={8}>
      <ToggleRow label={t('system.devPremium')} value={isPremium} onChange={setPremium} />
      <ToggleRow label={t('system.devOnline')} value={sys.online} onChange={(online) => sys.set({ online })} />
      <ToggleRow label={t('system.devEmpty')} value={sys.demoEmpty} onChange={(demoEmpty) => sys.set({ demoEmpty })} />
      <ToggleRow label={t('system.devNotif')} value={sys.notificationsAsked} onChange={(notificationsAsked) => sys.set({ notificationsAsked, notificationsGranted: false })} />
      <ToggleRow label={t('system.devUpdate')} value={sys.updateRequired} onChange={(updateRequired) => sys.set({ updateRequired })} />
      <ToggleRow label={t('system.devOnboardingSeen')} value={session.onboardingSeen} onChange={(v) => (v ? session.markOnboardingSeen() : session.resetOnboarding())} />
      <ToggleRow label={t('system.devAgeBlocked')} value={isAgeBlocked(session.ageBlockedUntil)} onChange={(v) => (v ? undefined : session.clearAgeBlock())} />
      <View style={styles.gap}>
        <Button kind="outline" label="Görüntü işleme testi" onPress={() => router.push('/dev/vision')} />
        <Button kind="outline" label="F1" onPress={() => router.push({ pathname: '/premium', params: { reason: 'league', next: '/league/new' } })} />
        <Button kind="outline" label="F2" onPress={() => router.push('/notifications-permission')} />
        <Button kind="outline" label={t('system.devError')} onPress={() => setCrash(true)} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({ gap: { gap: 8, marginTop: 16 } });
