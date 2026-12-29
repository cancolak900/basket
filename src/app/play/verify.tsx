import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, StyleSheet, useWindowDimensions, View } from 'react-native';

import { CameraScene } from '@/components/hud/camera-scene';
import { CheckItem, HudIconButton, HudPanel, StartButton, type CheckState } from '@/components/hud/hud';
import { Icon, type IconName } from '@/components/icon/icon';
import { Button } from '@/components/ui/button';
import { Tag } from '@/components/ui/tag';
import { Text } from '@/components/ui/text';
import { findAnyPlayable as findPlayable } from '@/features/custom/custom-store';
import { useAttempt } from '@/features/game/attempt-store';
import { startAttempt } from '@/features/game/game-service';
import { useLandscape } from '@/features/play/use-orientation';
import { isSupabaseConfigured } from '@/lib/supabase';

// MOCK: doğrulama sonuçları BasketVision'dan gelecek (docs/06 §1, 3. adım).

type Pre = 'light' | 'battery' | 'integrity';
const PRE: Record<Pre, { icon: IconName; key: string }> = {
  light: { icon: 'lightbulb', key: 'system.preLight' },
  battery: { icon: 'battery-low', key: 'system.preBattery' },
  integrity: { icon: 'shield-alert', key: 'system.preIntegrity' },
};

/**
 * B8 · Görüş doğrulama ve hazır ekranı (yatay). warn=1: kullanılan bir bölge kadrajda değil.
 * pre=light|battery|integrity: oyun öncesi uyarılar (F5). Işık yetersizse başlatılamaz; cihaz doğrulanamazsa antrenman.
 */
export default function Verify() {
  const { t } = useTranslation();
  useLandscape();
  const { id, warn, pre, training } = useLocalSearchParams<{ id: string; warn?: string; pre?: Pre; training?: string }>();
  const preWarn = pre && PRE[pre];
  const p = findPlayable(id ?? '');
  const { width, height } = useWindowDimensions();
  const [step, setStep] = useState(0);
  const [starting, setStarting] = useState(false);
  const setSession = useAttempt((s) => s.setSession);
  const warning = warn === '1';

  useEffect(() => {
    if (step >= 4) return;
    const tick = setTimeout(() => setStep((s) => s + 1), 450);
    return () => clearTimeout(tick);
  }, [step]);

  if (!p) return <Redirect href="/" />;
  const landscape = width > height;

  const checks: { label: string; state: CheckState }[] = [
    { label: t('setup.vHoop'), state: step > 0 ? 'done' : 'pending' },
    warning ? { label: t('setup.vZoneMissing'), state: step > 1 ? 'fail' : 'pending' } : { label: t('setup.vLines'), state: step > 1 ? 'done' : 'pending' },
    { label: t('setup.vStable'), state: step > 2 ? 'done' : 'pending' },
    { label: t('setup.vAngle'), state: step > 3 ? 'done' : 'pending' },
  ];
  const ready = checks.every((c) => c.state === 'done') && pre !== 'light';
  const practice = Boolean(training) || pre === 'integrity';

  // Tablolara girecek oyun sunucudan oturum alarak başlar; bağlantı yoksa antrenmana (docs/02 §7, B14).
  const start = async () => {
    if (practice || !isSupabaseConfigured) {
      setSession(undefined);
      router.replace({ pathname: '/play/game', params: practice ? { id: p.id, training: '1' } : { id: p.id } });
      return;
    }
    setStarting(true);
    const res = await startAttempt(p.id);
    setStarting(false);
    if (res.session) {
      setSession(res.session);
      router.replace({ pathname: '/play/game', params: { id: p.id } });
    } else if (res.error === 'offline') {
      router.replace({ pathname: '/play/training', params: { id: p.id, reason: 'offline' } });
    } else {
      Alert.alert(t('game.startFailedTitle'), t(res.error === 'rateLimited' ? 'auth.rateLimited' : 'auth.serverError'));
    }
  };

  return (
    <View style={styles.flex}>
      <CameraScene width={width} height={height} detected missingLeft3={warning} />
      <View style={styles.topLeft}>
        <HudIconButton icon="close" label={t('common.close')} onPress={() => router.back()} />
        <Tag kind="brand" icon="flame" label={p.name} />
      </View>
      <HudPanel style={[styles.panel, !landscape && styles.panelPortrait]}>
        <Text variant="title/l" style={styles.white}>
          {pre === 'light' && step > 3 ? t('system.preLightTitle') : warning ? t('setup.warnTitle') : t('setup.readyTitle')}
        </Text>
        <View style={styles.checks}>
          {checks.map((c) => (
            <CheckItem key={c.label} label={c.label} state={c.state} />
          ))}
        </View>
        {warning && step > 1 ? (
          <View style={styles.warn}>
            <Icon name="warning" size={22} rawColor="#FFFFFF" accent="brand/primary" />
            <Text variant="body/m" style={[styles.white, styles.flex1]}>
              {t('setup.zoneMissingHint', { name: p.name })}
            </Text>
          </View>
        ) : null}
        {preWarn && step > 3 ? (
          <View style={[styles.preWarn]} accessibilityRole="alert">
            <Icon name={preWarn.icon} size={22} rawColor="#FFFFFF" accent="brand/primary" />
            <Text variant="body/m" style={[styles.white, styles.flex1]}>
              {t(preWarn.key)}
            </Text>
          </View>
        ) : null}
        <StartButton
          label={t('setup.start')}
          disabled={!ready || starting}
          onPress={() => void start()}
        />
        {warning ? (
          <Button kind="text" label={t('setup.backToChallenge')} leadingIcon="arrow-left" onPress={() => router.dismissAll()} />
        ) : (
          <Text variant="body/s" style={styles.white}>
            {t('setup.startHint')}
          </Text>
        )}
      </HudPanel>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: '#05070F' },
  flex1: { flex: 1 },
  white: { color: '#FFFFFF' },
  topLeft: { position: 'absolute', top: 16, left: 60, flexDirection: 'row', alignItems: 'center', gap: 12 },
  panel: { position: 'absolute', right: 60, top: 16, bottom: 16, width: 320, justifyContent: 'center' },
  panelPortrait: { right: 16, left: 16, width: undefined, top: undefined },
  checks: { gap: 10 },
  warn: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  preWarn: { flexDirection: 'row', gap: 12, alignItems: 'flex-start', paddingVertical: 4 },
});
