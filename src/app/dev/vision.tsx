import { Redirect, router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { setTelemetryEnabled } from 'react-native-executorch';
import { Camera, useCameraPermission } from 'react-native-vision-camera';

import { Text } from '@/components/ui/text';
import { useLandscape } from '@/features/play/use-orientation';
import { type FocalSource } from '@/features/vision/camera-focal';
import { useShootingCamera } from '@/features/vision/shooting-camera';
import { useDeviceTilt } from '@/features/vision/device-tilt';
import { RotateToLandscapeWarning } from '@/features/vision/rotate-warning';
import { useDevicePosture } from '@/features/vision/use-device-posture';
import { sampleArc, type CourtCalibration, type FormErrorId, type PositionCode, type ShotType } from '@/features/vision/engine';
import { visionTestEnabled } from '@/features/vision/flags';
import { frameToScreen, screenToFrame } from '@/features/vision/geometry';
import { useBasketVision } from '@/features/vision/use-basket-vision';
import { ReleaseGauge, SessionStats, ShotMap, VisionOverlay } from '@/features/vision/vision-overlay';
import { useCourtCalibration } from '@/features/vision/use-court-calibration';

type CourtFeed = ReturnType<typeof useCourtCalibration>['feed'];
const FOCAL_TR: Record<FocalSource, string> = { intrinsics: 'kamera', device: 'cihaz', assumed: 'varsayılan' };

// Görüntü işleme test ekranı: hoopsight motoru (RF-DETR Nano + TS karar motoru).
// Tam kare + pota kırpıntısı, çember otomatik bulunur (dokunarak elle de verilebilir), basket/ıska canlı sayılır.
// 2/3 (brief §4.1, karar 2026-12-15): üçlük çizgisi görünüyorsa otomatik bulunur, karar çizgiye göre (kalibrasyonsuz);
// görünmüyorsa "Saha kalibrasyonu" (pota altı adımı + ivmeölçer) ile mesafeye göre.

// Kütüphanenin anonim indirme sayacını kapat: cihazdan izinsiz istek gitmesin (docs/08).
setTelemetryEnabled(false);

const SHOT_TYPE_TR: Partial<Record<ShotType, string>> = { layup: 'turnike', dunk: 'smaç', free_throw: 'serbest atış', tip_in: 'dokundurma' };
const POSITION_TR: Record<PositionCode, string> = {
  POTA_ALTI: 'pota altı', SERBEST: 'serbest atış', SAG_KOSE: 'sağ köşe', SAG_FORVET: 'sağ forvet', TEPE: 'tepe', SOL_FORVET: 'sol forvet', SOL_KOSE: 'sol köşe',
};
const FORM_TR: Record<FormErrorId, string> = { no_knee_bend: 'diz bükülmedi', no_elbow_bend: 'dirsek bükülmedi', two_hand_push: 'iki elle itti' };
const COLORS: Record<string, string> = { ball: '#FF5A1F', rim: '#3BE37A', player: '#3DD9FF', net: '#C9A2FF', backboard: '#BBBBBB' };

export default function DevVision() {
  useLandscape();
  const { hasPermission, requestPermission } = useCameraPermission();
  const { device, zoom, displayZoom, mainFocal35 } = useShootingCamera();
  const { width: vw, height: vh } = useWindowDimensions();
  const tilt = useDeviceTilt();
  const { posture, rotation } = useDevicePosture();
  const setCourtRef = useRef<(c: CourtCalibration | null) => void>(() => {});
  const camera = useMemo(() => ({ tilt, focal35: mainFocal35, zoom: displayZoom }), [tilt, mainFocal35, displayZoom]);
  // Saha kalibrasyonu motorun çözdüğü odağı kullanır (iOS: iç parametreler); kalibrasyon kareleri ref üzerinden
  const feedRef = useRef<CourtFeed | null>(null);
  const onFrame = useCallback<CourtFeed>((f, rim) => feedRef.current?.(f, rim), []);
  const v = useBasketVision({ onFrame, camera });
  const cc = useCourtCalibration({ tilt, focal35: v.focal?.f35 ?? (mainFocal35 !== undefined ? mainFocal35 * displayZoom : undefined), onCalibrated: (c) => setCourtRef.current(c) });
  useEffect(() => {
    feedRef.current = cc.feed;
  }, [cc.feed]);
  useEffect(() => {
    setCourtRef.current = v.setCourt;
  }, [v.setCourt]);
  const [vu, setVu] = useState(false);
  const [debug, setDebug] = useState(false);
  const [fps, setFps] = useState(0);
  const counter = useRef({ n: 0, since: 0 });

  useEffect(() => {
    if (!hasPermission) void requestPermission();
  }, [hasPermission, requestPermission]);

  useEffect(() => {
    if (!v.frame) return;
    const c = counter.current;
    c.n += 1;
    if (!c.since) c.since = v.frame.t;
    if (v.frame.t - c.since >= 1000) {
      setFps(Math.round((c.n * 1000) / (v.frame.t - c.since)));
      c.n = 0;
      c.since = v.frame.t;
    }
  }, [v.frame]);

  if (!visionTestEnabled) return <Redirect href="/" />;
  if (!hasPermission || !device) {
    return (
      <View style={[styles.flex, styles.center]}>
        <Text variant="body/m" style={styles.white}>
          {!device ? 'Kamera bulunamadı' : 'Kamera izni bekleniyor'}
        </Text>
      </View>
    );
  }

  const fw = v.frame?.w ?? 1920;
  const fh = v.frame?.h ?? 1080;
  const aspect = fw / fh;
  const toScreen = (b: { x1: number; y1: number; x2: number; y2: number }) =>
    frameToScreen({ x1: b.x1 / fw, y1: b.y1 / fh, x2: b.x2 / fw, y2: b.y2 / fh }, aspect, vw, vh);

  const made = v.events.filter((e) => e.made).length;
  const last = v.events[v.events.length - 1];
  const st = {
    loading: 'Model yükleniyor…',
    searching: 'Çember aranıyor (dokunarak işaretleyebilirsin)',
    tracking: 'Çember bulundu',
    manual: 'Çember elle işaretli',
    error: `Hata: ${v.error}`,
  }[v.status];
  const ms = v.frame?.ms;
  const deg = (r: number) => Math.round((r * 180) / Math.PI);
  const ccs = cc.state;
  const calibText =
    ccs.step === 'under'
      ? `Pota altı: ${ccs.seen ? `${(ccs.heldMs / 1000).toFixed(1)} / 2 sn` : 'oyuncu bekleniyor'}`
      : ccs.step === 'failed'
        ? `Kalibrasyon olmadı: ${ccs.reason}`
        : ccs.step === 'done'
          ? ccs.lowCamera
            ? `Telefon alçak (${ccs.court.pose.heightM.toFixed(2)} m): telefonu biraz yükselt; 2/3 kapalı`
            : v.calib?.court
              ? `Saha: kamera ${ccs.court.pose.heightM.toFixed(2)} m, eğim ${deg(ccs.court.pose.pitchRad)}°${ccs.suspicious ? ` · şüpheli (çember oranı ${ccs.court.rimRangeRatio.toFixed(2)})` : ''}`
              : 'Saha kalibrasyonu düştü (kamera değişti): yeniden yap'
          : v.calib?.court?.source === 'arc'
            ? `Üçlük çizgisinden saha: kamera ${v.calib.court.pose.heightM.toFixed(2)} m, yay ${v.calib.court.arcRadiusM?.toFixed(2)} m · 2/3 ve konum`
            : v.threeArc
            ? 'Üçlük çizgisi bulundu: 2/3 çizgiye göre (konum için telefon eğimi gerekli)'
            : 'Çizgi bulunamadı: 2/3 için saha kalibrasyonu';

  return (
    <View style={styles.flex}>
      <Camera style={StyleSheet.absoluteFill} device={device} zoom={zoom} isActive outputs={[v.frameOutput]} resizeMode="contain" orientationSource="interface" />
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={(e) => {
          const p = screenToFrame(e.nativeEvent.locationX, e.nativeEvent.locationY, aspect, vw, vh);
          v.setManualRim(p.x * fw, p.y * fh, fw, fh);
        }}
      />

      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        {debug && v.crop
          ? (() => {
              const s = toScreen({ x1: v.crop.x, y1: v.crop.y, x2: v.crop.x + v.crop.size, y2: v.crop.y + v.crop.size });
              return <View style={[styles.crop, { left: s.x1, top: s.y1, width: s.x2 - s.x1, height: s.y2 - s.y1 }]} />;
            })()
          : null}
        {(debug ? (v.frame?.dets ?? []) : []).map((d, i) => {
          const s = toScreen(d);
          return (
            <View key={i} style={[styles.box, { left: s.x1, top: s.y1, width: s.x2 - s.x1, height: s.y2 - s.y1, borderColor: COLORS[d.cls] ?? '#888' }]}>
              <Text variant="label/s" style={styles.white}>
                {d.cls} {Math.round(d.score * 100)}
              </Text>
            </View>
          );
        })}
        {v.threeArc && (debug || !v.events.length)
          ? sampleArc(v.threeArc, 90).map((p, i) => {
              const s = toScreen({ x1: p.x, y1: p.y, x2: p.x, y2: p.y });
              return <View key={`a${i}`} style={[styles.arcDot, { left: s.x1 - 2, top: s.y1 - 2 }]} />;
            })
          : null}
        {debug
          ? last?.shooter?.feetPx.map((p, i) => {
              const s = toScreen({ x1: p.x, y1: p.y, x2: p.x, y2: p.y });
              return <View key={`f${i}`} style={[styles.foot, { left: s.x1 - 5, top: s.y1 - 5 }]} />;
            })
          : null}
      </View>

      {/* Ball AI tarzı canlı çizim: top izi, iskelet, çember, bırakış açısı, şut kartı (oyun ekranıyla aynı bileşen) */}
      <VisionOverlay frame={v.frame} liveTrail={v.engineState?.trail} rim={v.engineState?.rim ?? v.calib?.rim} last={last} viewW={vw} viewH={vh} />

      <View style={styles.gaugeBox} pointerEvents="none">
        <ReleaseGauge ev={last} now={v.frame?.t ?? 0} />
      </View>

      <View style={styles.statsBox} pointerEvents="none">
        <SessionStats events={v.events} />
        {v.events.some((e) => e.position) ? <ShotMap events={v.events} /> : null}
      </View>

      <View style={styles.hud} pointerEvents="box-none">
        <View style={styles.statusRow}>
          <View style={[styles.statusDot, { backgroundColor: v.status === 'tracking' || v.status === 'manual' ? '#C6FF3D' : v.status === 'error' ? '#FF5A1F' : '#94A3B8' }]} />
          <Text variant="label/m" style={styles.white}>{st}</Text>
        </View>
        {debug ? (<>
        <Text variant="label/s" style={styles.white}>
          {v.modelVersion} · {fps} kare/sn · {displayZoom.toFixed(1).replace('.', ',')}x · odak {v.focal ? `${Math.round(v.focal.f35)} mm (${FOCAL_TR[v.focal.source]})` : '–'} · tam {ms?.full ?? 0} ms · kırpıntı {ms?.crop ?? 0} ms · kopya {ms?.copy ?? 0} ms · poz {ms?.pose ?? 0} ms
        </Text>
        <Text variant="label/s" style={styles.white}>Motor: {v.engineState?.phase ?? '-'}</Text>
        <Text variant="label/s" style={styles.white}>
          {calibText} · telefon eğimi {tilt ? `${deg(tilt.pitchRad)}° / yatırma ${deg(tilt.rollRad)}°` : 'yok'}
        </Text>
        <Text variant="label/m" style={styles.white}>
          Basket {made} · Iska {v.events.length - made}
        </Text>
        {last ? (
          <Text variant="label/m" style={{ color: last.made ? '#3BE37A' : '#FF5A5A' }}>
            Son: {last.made ? 'BASKET' : 'ISKA'} ({Math.round(last.conf.made * 100)}%)
            {SHOT_TYPE_TR[last.shotType] ? ` · ${SHOT_TYPE_TR[last.shotType]}` : ''}
            {last.points !== undefined
              ? ` · ${last.points === null ? '2/3 belirsiz' : `${last.points} sayılık`} (${last.pointsMethod === 'line' ? 'çizgi' : `${last.distanceM?.toFixed(1)} m`})`
              : ''}
            {last.position ? ` · ${last.position.code ? POSITION_TR[last.position.code] : 'konum belirsiz'} (${Math.round(last.position.angleDeg)}°, ${last.position.distanceM.toFixed(1)} m)` : ''}
            {last.ambiguity?.length ? ` · ${last.ambiguity.join(', ')}` : ''}
          </Text>
        ) : null}
        {last?.release && (last.release.angleDeg != null || last.release.releaseMs != null) ? (
          <Text variant="label/m" style={styles.white}>
            Bırakış:{last.release.angleDeg != null ? ` açı ${Math.round(last.release.angleDeg)}°` : ''}
            {last.release.releaseMs != null ? ` · süre ${(last.release.releaseMs / 1000).toFixed(2)} sn` : ''}
            {last.release.releaseHeightM != null ? ` · yükseklik ${last.release.releaseHeightM.toFixed(1)} m` : ''}
            {last.release.speedMps != null ? ` · ${last.release.speedMps.toFixed(1)} m/sn` : ''}
          </Text>
        ) : null}
        {last?.form ? (
          <Text variant="label/m" style={styles.white}>
            Form: {last.form.length ? last.form.map((e) => FORM_TR[e.id]).join(', ') : 'belirgin hata yok'}
            {last.formInfo ? ` (diz ${last.formInfo.kneeDeg ?? '?'}°, dirsek ${last.formInfo.elbowDeg ?? '?'}°, ${last.formInfo.frames} poz)` : ''}
          </Text>
        ) : null}
        </>) : null}
      </View>

      {ccs.step === 'under' ? (
        <View style={styles.prompt} pointerEvents="none">
          <Text variant="hud/label" style={styles.white}>Potanın altına git, 2 saniye dur</Text>
          <Text variant="label/m" style={styles.white}>
            {ccs.seen ? `${(ccs.heldMs / 1000).toFixed(1)} / 2 sn` : 'Ayakların ve pota kadrajda olmalı'}
          </Text>
        </View>
      ) : null}

      <View style={styles.bar}>
        <Btn
          label={ccs.step === 'under' ? 'Kalibrasyonu iptal' : 'Saha kalibrasyonu'}
          onPress={() => (ccs.step === 'under' ? cc.cancel() : v.calib ? cc.start() : undefined)}
        />
        <Btn label="Sıfırla" onPress={v.reset} />
        <Btn label={debug ? 'Ayrıntı: açık' : 'Ayrıntı'} onPress={() => setDebug(!debug)} />
        <Btn
          label={vu ? 'Renk: VU' : 'Renk: UV'}
          onPress={() => {
            setVu(!vu);
            v.setVuOrder(!vu);
          }}
        />
        <Btn label="Kapat" onPress={() => router.back()} />
      </View>
      {posture === 'portrait' ? <RotateToLandscapeWarning rotation={rotation} onQuit={() => router.back()} /> : null}
    </View>
  );
}

function Btn({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.btn}>
      <Text variant="label/m" style={styles.white}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: '#000' },
  center: { alignItems: 'center', justifyContent: 'center' },
  white: { color: '#FFFFFF' },
  box: { position: 'absolute', borderWidth: 2 },
  crop: { position: 'absolute', borderWidth: 1, borderColor: '#FFE14D', borderStyle: 'dashed' },
  arcDot: { position: 'absolute', width: 4, height: 4, borderRadius: 2, backgroundColor: '#FF3B3B' },
  foot: { position: 'absolute', width: 10, height: 10, borderRadius: 5, backgroundColor: '#00F0FF' },
  hud: { position: 'absolute', top: 12, left: 56, maxWidth: '62%', gap: 2, padding: 8, borderRadius: 12, backgroundColor: 'rgba(11,11,15,0.72)' },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  gaugeBox: { position: 'absolute', left: 56, bottom: 12 },
  statsBox: { position: 'absolute', top: 12, right: 56, alignItems: 'flex-end', gap: 8 },
  bar: { position: 'absolute', right: 56, bottom: 12, flexDirection: 'row', gap: 8 },
  prompt: { position: 'absolute', alignSelf: 'center', top: '40%', alignItems: 'center', gap: 4, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.65)' },
  btn: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999, backgroundColor: 'rgba(11,11,15,0.72)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)' },
});
