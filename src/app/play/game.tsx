import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { CourtMap, type ZoneState } from '@/components/court/court-map';
import { CameraScene } from '@/components/hud/camera-scene';
import { CameraHint, HudPanel, ShotResult } from '@/components/hud/hud';
import { Icon } from '@/components/icon/icon';
import { Button } from '@/components/ui/button';
import { Tag } from '@/components/ui/tag';
import { Text } from '@/components/ui/text';
import type { Playable } from '@/data/catalog';
import { findAnyPlayable as findPlayable } from '@/features/custom/custom-store';
import { ZONES, type ZoneCode } from '@/data/zones';
import { useAttempt } from '@/features/game/attempt-store';
import { useMockGame } from '@/features/game/use-mock-game';
import { mmss, zonesSummary } from '@/features/play/format';
import { useLandscape } from '@/features/play/use-orientation';
import { visionTestEnabled } from '@/features/vision/flags';
import { RotateToLandscapeWarning } from '@/features/vision/rotate-warning';
import { useDevicePosture } from '@/features/vision/use-device-posture';
import { VisionCameraLayer } from '@/features/vision/vision-camera';
import { useTheme } from '@/theme/theme-provider';

const W = '#FFFFFF';

/** B9 · Challenge, B10 · Zamana karşı, B11 · Oyun içi katmanlar (yatay). */
export default function GameRoute() {
  const { id, training } = useLocalSearchParams<{ id: string; training?: string }>();
  const p = findPlayable(id ?? '');
  if (!p) return <Redirect href="/" />;
  return <Game p={p} training={training} />;
}

function Game({ p, training }: { p: Playable; training?: string }) {
  const { t } = useTranslation();
  useLandscape();
  const { colors } = useTheme();
  const { width, height } = useWindowDimensions();
  // Test derlemesinde şutları kamera + hoopsight motoru sayar; mağaza derlemesinde sahte motor (docs/09 adım 17)
  const g = useMockGame(p, { training: training === '1', external: visionTestEnabled });
  const setLast = useAttempt((s) => s.setLast);
  const takeSession = useAttempt((s) => s.takeSession);
  const isC = p.type === 'CHALLENGE';
  // Kamera yatay dururken çalışır: telefon dik durursa oyun duraklar ve "yatay çevir" uyarısı çıkar
  const { posture, rotation } = useDevicePosture(visionTestEnabled);
  const portrait = visionTestEnabled && posture === 'portrait';

  useEffect(() => {
    if (portrait && g.phase === 'playing') g.pause();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [portrait, g.phase]);

  useEffect(() => {
    if (g.phase === 'finished') {
      const a = g.attempt();
      // Antrenmanda oturum kullanılmaz; tablolara girecek oyunda B8'de alınan oturum bağlanır.
      setLast(a.training ? a : { ...a, sessionId: takeSession(p.id) });
      router.replace({ pathname: '/play/result', params: { id: p.id } });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [g.phase]);

  const mapStates: Partial<Record<ZoneCode, ZoneState>> = {};
  if (isC) {
    for (const s of p.steps) mapStates[s.zone] = 'off';
    for (const z of g.doneZones) mapStates[z] = 'done';
    if (g.currentZone) mapStates[g.currentZone] = 'active';
  } else for (const z of p.allowedZones) mapStates[z] = 'default';

  const last10 = !isC && g.timeLeft <= 10;
  const shot = g.lastShot;

  return (
    <View style={styles.flex}>
      {visionTestEnabled ? <VisionCameraLayer onShot={(e) => g.shot(e.made, e.zone, e.valid === false && e.zone != null)} /> : <CameraScene width={width} height={height} />}
      <Pressable style={StyleSheet.absoluteFill} accessibilityLabel={t('game.tapToPause')} onPress={g.pause} />

      <View style={styles.tag} pointerEvents="none">
        <Tag kind="brand" icon={isC ? 'flame' : 'timer'} label={p.name} />
      </View>

      <HudPanel style={styles.left}>
        {isC && g.currentZone ? (
          <>
            <Text variant="label/s" style={{ color: colors['game/miss'] }}>
              {t('game.nextZone')}
            </Text>
            <Text variant="hud/label" style={styles.white}>
              {ZONES[g.currentZone].name}
            </Text>
            <Text variant="label/m" style={{ color: colors['game/make'] }}>
              {t('game.pointsLabel', { range: ZONES[g.currentZone].range, points: ZONES[g.currentZone].value })}
            </Text>
          </>
        ) : (
          <>
            <Text variant="label/s" style={{ color: colors['game/miss'] }}>
              {t('game.allowedZones')}
            </Text>
            <Text variant="hud/label" style={styles.white}>
              {p.type === 'ZAMANA_KARSI' ? zonesSummary(p.allowedZones) : ''}
            </Text>
          </>
        )}
        <CourtMap states={mapStates} fallback="off" hud width={258} />
      </HudPanel>

      <HudPanel style={styles.right}>
        {isC ? (
          <>
            <Text variant="label/m" style={{ color: colors['game/miss'] }}>
              {t('game.score')}
            </Text>
            <View style={styles.baseline}>
              <Text variant="hud/score" style={styles.white}>
                {String(g.score)}
              </Text>
              {p.type === 'CHALLENGE' ? (
                <Text variant="title/l" style={{ color: colors['game/miss'] }}>{`/${g.attempt().max}`}</Text>
              ) : null}
            </View>
            <View style={styles.baseline}>
              <Text variant="label/s" style={{ color: colors['game/miss'] }}>
                {t('game.shotsLeft')}
              </Text>
              <Text variant="hud/label" style={styles.white}>{`${g.shotsLeftInStep}/${g.stepShots}`}</Text>
            </View>
          </>
        ) : (
          <>
            <Text variant="label/m" style={{ color: colors['game/miss'] }}>
              {t('game.timeLeft')}
            </Text>
            <Text variant="hud/score" style={{ color: last10 ? colors['game/invalid'] : W }} accessibilityLiveRegion={last10 ? 'assertive' : 'none'}>
              {mmss(g.timeLeft)}
            </Text>
            <View style={styles.baseline}>
              <Text variant="label/s" style={{ color: colors['game/miss'] }}>
                {t('game.score')}
              </Text>
              <Text variant="hud/label" style={styles.white}>
                {String(g.score)}
              </Text>
            </View>
          </>
        )}
      </HudPanel>

      {g.phase === 'playing' && shot ? (
        <View style={styles.bottom} pointerEvents="none">
          <ShotResult
            key={shot.id}
            kind={shot.kind}
            label={shot.kind === 'make' ? t('game.make') : shot.kind === 'miss' ? t('game.miss') : t('game.invalid')}
            detail={shot.kind === 'make' ? `+${shot.points}` : shot.kind === 'invalid' ? t('game.invalidDetail') : undefined}
          />
        </View>
      ) : null}

      {g.alert === 'playerLost' ? (
        <View style={styles.bottom}>
          <Pressable onPress={g.clearAlert}>
            <CameraHint tone="warning" icon="user" text={t('game.playerLost')} />
          </Pressable>
        </View>
      ) : null}

      {g.phase === 'countdown' && g.alert === 'none' ? (
        <View style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: colors['surface/hud'] }]} pointerEvents="none">
          <Text variant="hud/label" style={{ color: colors['game/make'] }}>
            {t('game.getReady')}
          </Text>
          <Text variant="hud/score" style={styles.countdown} accessibilityLiveRegion="assertive">
            {String(g.countdown)}
          </Text>
          <Text variant="title/s" style={styles.white}>
            {t('game.raiseHand')}
          </Text>
        </View>
      ) : null}

      {g.phase === 'paused' ? (
        <View style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: colors['surface/hud'] }]}>
          <View style={[styles.modal, { backgroundColor: colors['surface/raised'] }]}>
            <Text variant="title/l">{t('game.paused')}</Text>
            <Text variant="body/m" color="text/tertiary">
              {t('game.pausedStatus', { score: g.score, left: g.shotsLeftInStep })}
            </Text>
            <Button label={t('game.resume')} leadingIcon="play-fill" onPress={g.resume} style={styles.stretch} />
            <Button kind="outline" label={t('game.restart')} onPress={() => router.replace({ pathname: '/play/game', params: training ? { id: p.id, training } : { id: p.id } })} style={styles.stretch} />
            <Button kind="text" label={t('game.quit')} onPress={() => router.dismissAll()} style={styles.selfCenter} />
            <Text variant="body/s" color="text/tertiary">
              {t('game.quitNote')}
            </Text>
            {__DEV__ ? (
              <View style={styles.devRow}>
                <Button kind="text" label={t('game.devSimLost')} onPress={() => { g.resume(); g.simulate('playerLost'); }} />
                <Button kind="text" label={t('game.devSimMoved')} onPress={() => { g.resume(); g.simulate('phoneMoved'); }} />
              </View>
            ) : null}
          </View>
        </View>
      ) : null}

      {g.alert === 'phoneMoved' ? (
        <View style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: colors['surface/hud'] }]}>
          <View style={[styles.modal, { backgroundColor: colors['surface/raised'] }]}>
            <View style={[styles.alertIcon, { backgroundColor: colors['brand/primary-subtle'] }]}>
              <Icon name="smartphone" size={30} color="brand/primary" />
            </View>
            <Text variant="title/l">{t('game.phoneMovedTitle')}</Text>
            <Text variant="body/m" color="text/secondary" style={styles.centerText}>
              {t('game.phoneMovedBody')}
            </Text>
            <Button label={t('game.reverify')} onPress={() => router.replace({ pathname: '/play/verify', params: training ? { id: p.id, training } : { id: p.id } })} style={styles.stretch} />
            <Button kind="text" label={t('game.quit')} onPress={() => router.dismissAll()} style={styles.selfCenter} />
          </View>
        </View>
      ) : null}

      {portrait ? <RotateToLandscapeWarning rotation={rotation} onQuit={() => router.back()} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: '#05070F' },
  white: { color: W },
  tag: { position: 'absolute', top: 16, left: 60 },
  left: { position: 'absolute', left: 60, top: 52, width: 300 },
  right: { position: 'absolute', right: 60, top: 52, minWidth: 220, alignItems: 'flex-end', gap: 6 },
  baseline: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 16, alignItems: 'center' },
  center: { alignItems: 'center', justifyContent: 'center', gap: 4 },
  countdown: { color: W, fontSize: 200, lineHeight: 200 },
  modal: { width: 380, padding: 24, gap: 12, alignItems: 'center', borderRadius: 4 },
  stretch: { alignSelf: 'stretch' },
  selfCenter: { alignSelf: 'center' },
  centerText: { textAlign: 'center' },
  alertIcon: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center' },
  devRow: { flexDirection: 'row', gap: 16 },
});
