import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { CameraScene } from '@/components/hud/camera-scene';
import { HudPanel, ShotResult } from '@/components/hud/hud';
import { Icon } from '@/components/icon/icon';
import { Button } from '@/components/ui/button';
import { Tag } from '@/components/ui/tag';
import { Text } from '@/components/ui/text';
import { drillTarget, findDrill, formatDuration, useDrillBest, useDrillGame, useDrillRecords, type Drill } from '@/features/drills/drills';
import { useLandscape } from '@/features/play/use-orientation';
import { visionTestEnabled } from '@/features/vision/flags';
import { RotateToLandscapeWarning } from '@/features/vision/rotate-warning';
import { useShotLog } from '@/features/vision/shot-log';
import { useDevicePosture } from '@/features/vision/use-device-posture';
import { VisionCameraLayer } from '@/features/vision/vision-camera';
import { fmtSec } from '@/features/vision/vision-overlay';
import { useTheme } from '@/theme/theme-provider';

const W = '#FFFFFF';

/** İdman oyunu (yatay): nerede durulacağı, ilerleme merdiveni, süre ve sayaçlar. */
export default function DrillGameRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const d = findDrill(id);
  if (!d) return <Redirect href="/idman" />;
  return <DrillGame d={d} />;
}

function DrillGame({ d }: { d: Drill }) {
  const { t } = useTranslation();
  useLandscape();
  const { colors } = useTheme();
  const { width, height } = useWindowDimensions();
  // Test derlemesinde şutları kamera + hoopsight motoru sayar (docs/09 adım 17)
  const g = useDrillGame(d, { external: visionTestEnabled });
  const best = useDrillBest(d.id);
  const finish = useDrillRecords((s) => s.finish);
  // Kamera yatay dururken çalışır: telefon dik durursa oyun duraklar ve "yatay çevir" uyarısı çıkar
  const { posture, rotation } = useDevicePosture(visionTestEnabled);
  const portrait = visionTestEnabled && posture === 'portrait';
  // Motorun şut olayları (sağ paneldeki ortalamalar ve sonuç ekranındaki şut analizi); her yeni oyunda sıfırdan
  const shotLog = useShotLog();
  useEffect(() => {
    shotLog.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const avg = (xs: (number | undefined)[]) => {
    const v = xs.filter((x): x is number => x != null);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : undefined;
  };
  const avgAngle = avg(shotLog.events.map((e) => e.release?.angleDeg));
  const avgRelease = avg(shotLog.events.map((e) => e.release?.releaseMs));

  useEffect(() => {
    if (portrait && g.phase === 'playing') g.pause();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [portrait, g.phase]);

  useEffect(() => {
    if (g.phase !== 'finished') return;
    finish(d, { made: g.made, shots: g.shots, timeMs: g.elapsedMs, at: new Date().toISOString() });
    router.replace({ pathname: '/drill/[id]/result', params: { id: d.id } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [g.phase]);

  const spot = d.spots[g.spotIndex]!;
  const cells = d.ladder?.cells ?? d.spots.map((_, i) => String(i + 1));
  const activeCell = d.ladder ? d.ladder.cellOf(g.spotIndex) : g.spotIndex;
  const hint = d.kind === 'fixed' ? t('drill.shotsLeft', { count: g.shotsLeftAtSpot }) : spot.hint;
  const timed = d.kind === 'timed';
  const last10 = timed && g.leftMs <= 10_000;
  const recordLine = best
    ? d.kind === 'progress'
      ? t('drill.recordTime', { time: formatDuration(best.timeMs), shots: best.shots })
      : t('drill.recordMakes', { made: best.made })
    : undefined;

  return (
    <View style={styles.flex}>
      {visionTestEnabled ? <VisionCameraLayer
          onShot={(e) => {
            if (g.phase === 'playing') shotLog.add(e);
            g.shot(e.made);
          }}
        /> : <CameraScene width={width} height={height} />}
      <Pressable style={StyleSheet.absoluteFill} accessibilityLabel={t('game.tapToPause')} onPress={g.pause} />

      <View style={styles.tag} pointerEvents="none">
        <Tag kind="brand" icon={d.icon} label={d.title} />
      </View>

      <HudPanel style={styles.left}>
        <Text variant="label/s" style={{ color: colors['game/miss'] }}>
          {t('drill.now')}
        </Text>
        <Text variant="hud/label" style={styles.white}>
          {spot.label}
        </Text>
        {hint ? (
          <View style={styles.hintRow}>
            {d.id === 'step-back' ? (
              <Icon name={g.made < 9 ? 'caret-down' : 'caret-up'} size={18} rawColor={colors['game/make']} />
            ) : null}
            <Text variant="label/m" style={{ color: colors['game/make'] }}>
              {hint}
            </Text>
          </View>
        ) : null}
        {cells.length > 1 ? (
          <View style={styles.ladder} accessibilityElementsHidden>
            {cells.map((c, i) => {
              const active = i === activeCell;
              return (
                <View
                  key={c}
                  style={[styles.cell, { borderColor: active ? colors['brand/primary'] : 'rgba(255,255,255,0.25)', backgroundColor: active ? colors['brand/primary'] : 'transparent' }]}>
                  <Text variant="label/xs" style={{ color: active ? W : colors['game/miss'] }}>
                    {c}
                  </Text>
                </View>
              );
            })}
          </View>
        ) : null}
      </HudPanel>

      <HudPanel style={styles.right}>
        <Text variant="label/m" style={{ color: colors['game/miss'] }}>
          {timed ? t('drill.timeLeft') : t('drill.time')}
        </Text>
        <Text variant="hud/score" style={{ color: last10 ? colors['game/invalid'] : W }}>
          {formatDuration(timed ? g.leftMs + 999 : g.elapsedMs)}
        </Text>
        <View style={styles.baseline}>
          <Text variant="label/s" style={{ color: colors['game/miss'] }}>
            {t('drill.baskets')}
          </Text>
          <Text variant="hud/label" style={styles.white}>
            {d.kind === 'progress' ? `${g.made}/${drillTarget(d)}` : String(g.made)}
          </Text>
        </View>
        <View style={styles.baseline}>
          <Text variant="label/s" style={{ color: colors['game/miss'] }}>
            {t('drill.shots')}
          </Text>
          <Text variant="hud/label" style={styles.white}>
            {d.kind === 'fixed' ? `${g.shots}/${drillTarget(d)}` : String(g.shots)}
          </Text>
        </View>
        {avgAngle !== undefined ? (
          <View style={styles.baseline}>
            <Text variant="label/s" style={{ color: colors['game/miss'] }}>
              {t('drill.avgAngle')}
            </Text>
            <Text variant="numeric" style={styles.white}>
              {`${Math.round(avgAngle)}°`}
            </Text>
          </View>
        ) : null}
        {avgRelease !== undefined ? (
          <View style={styles.baseline}>
            <Text variant="label/s" style={{ color: colors['game/miss'] }}>
              {t('drill.avgRelease')}
            </Text>
            <Text variant="numeric" style={styles.white}>
              {`${fmtSec(avgRelease)} sn`}
            </Text>
          </View>
        ) : null}
        {recordLine ? (
          <Text variant="body/s" style={{ color: colors['game/miss'] }}>
            {recordLine}
          </Text>
        ) : null}
      </HudPanel>

      {g.phase === 'playing' && g.lastShot ? (
        <View style={styles.bottom} pointerEvents="none">
          <ShotResult key={g.lastShot.id} kind={g.lastShot.made ? 'make' : 'miss'} label={g.lastShot.made ? t('game.make') : t('game.miss')} />
        </View>
      ) : null}

      {g.phase === 'countdown' ? (
        <View style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: colors['surface/hud'] }]} pointerEvents="none">
          <Text variant="hud/label" style={{ color: colors['game/make'] }}>
            {t('game.getReady')}
          </Text>
          <Text variant="hud/score" style={styles.countdown} accessibilityLiveRegion="assertive">
            {String(g.countdown)}
          </Text>
          <Text variant="title/s" style={styles.white}>
            {d.spots[0]!.label}
          </Text>
        </View>
      ) : null}

      {g.phase === 'paused' ? (
        <View style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: colors['surface/hud'] }]}>
          <View style={[styles.modal, { backgroundColor: colors['surface/raised'] }]}>
            <Text variant="title/l">{t('game.paused')}</Text>
            <Text variant="body/m" color="text/tertiary">
              {t('drill.pausedStatus', { made: g.made, time: formatDuration(g.elapsedMs) })}
            </Text>
            <Button label={t('game.resume')} leadingIcon="play-fill" onPress={g.resume} style={styles.stretch} />
            <Button
              kind="outline"
              label={t('game.restart')}
              onPress={() => router.replace({ pathname: '/drill/[id]/game', params: { id: d.id } })}
              style={styles.stretch}
            />
            <Button kind="text" label={t('game.quit')} onPress={() => router.back()} style={styles.selfCenter} />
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
  left: { position: 'absolute', left: 60, top: 52, width: 330, gap: 6 },
  right: { position: 'absolute', right: 60, top: 52, minWidth: 220, alignItems: 'flex-end', gap: 6 },
  hintRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  ladder: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 8 },
  cell: { width: 26, height: 26, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  baseline: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 16, alignItems: 'center' },
  center: { alignItems: 'center', justifyContent: 'center', gap: 4 },
  countdown: { color: W, fontSize: 200, lineHeight: 200 },
  modal: { width: 380, padding: 24, gap: 12, alignItems: 'center', borderRadius: 4 },
  stretch: { alignSelf: 'stretch' },
  selfCenter: { alignSelf: 'center' },
});
