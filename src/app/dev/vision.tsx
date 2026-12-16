import { Redirect, router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { setTelemetryEnabled } from 'react-native-executorch';
import { Camera, useCameraDevice, useCameraPermission } from 'react-native-vision-camera';

import { Text } from '@/components/ui/text';
import { useLandscape } from '@/features/play/use-orientation';
import { useDeviceTilt } from '@/features/vision/device-tilt';
import { sampleArc, type CourtCalibration, type FormErrorId, type PositionCode, type ShotType } from '@/features/vision/engine';
import { visionTestEnabled } from '@/features/vision/flags';
import { frameToScreen, screenToFrame } from '@/features/vision/geometry';
import { useBasketVision } from '@/features/vision/use-basket-vision';
import { useCourtCalibration } from '@/features/vision/use-court-calibration';

// Görüntü işleme test ekranı: hoopsight motoru (RF-DETR Nano + TS karar motoru).
// Tam kare + pota kırpıntısı, çember otomatik bulunur (dokunarak elle de verilebilir), basket/ıska canlı sayılır.
// 2/3 (brief §4.1, karar 2026-12-15): üçlük çizgisi görünüyorsa otomatik bulunur, karar çizgiye göre (kalibrasyonsuz);
// görünmüyorsa "Saha kalibrasyonu" (pota altı adımı + ivmeölçer) ile mesafeye göre.

// Kütüphanenin anonim indirme sayacını kapat: cihazdan izinsiz istek gitmesin (docs/08).
setTelemetryEnabled(false);

const SHOT_TYPE_TR: Partial<Record<ShotType, string>> = { layup: 'turnike', dunk: 'smaç', free_throw: 'serbest atış', tip_in: 'dokundurma' };
/** COCO iskeleti (kollar, gövde, bacaklar, burun–omuz). */
const SKELETON: [number, number][] = [[5, 7], [7, 9], [6, 8], [8, 10], [5, 6], [5, 11], [6, 12], [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [0, 5], [0, 6]];
const POSITION_TR: Record<PositionCode, string> = {
  POTA_ALTI: 'pota altı', SERBEST: 'serbest atış', SAG_KOSE: 'sağ köşe', SAG_FORVET: 'sağ forvet', TEPE: 'tepe', SOL_FORVET: 'sol forvet', SOL_KOSE: 'sol köşe',
};
const FORM_TR: Record<FormErrorId, string> = { no_knee_bend: 'diz bükülmedi', no_elbow_bend: 'dirsek bükülmedi', two_hand_push: 'iki elle itti' };
const COLORS: Record<string, string> = { ball: '#FF5A1F', rim: '#3BE37A', player: '#3DD9FF', net: '#C9A2FF', backboard: '#BBBBBB' };

export default function DevVision() {
  useLandscape();
  const { hasPermission, requestPermission } = useCameraPermission();
  const device = useCameraDevice('back');
  const { width: vw, height: vh } = useWindowDimensions();
  const tilt = useDeviceTilt();
  const setCourtRef = useRef<(c: CourtCalibration | null) => void>(() => {});
  const cc = useCourtCalibration({ tilt, focal35: device?.focalLength, onCalibrated: (c) => setCourtRef.current(c) });
  const camera = useMemo(() => ({ tilt, focal35: device?.focalLength }), [tilt, device?.focalLength]);
  const v = useBasketVision({ onFrame: cc.feed, camera });
  useEffect(() => {
    setCourtRef.current = v.setCourt;
  }, [v.setCourt]);
  const [vu, setVu] = useState(false);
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
      <Camera style={StyleSheet.absoluteFill} device={device} isActive outputs={[v.frameOutput]} resizeMode="cover" orientationSource="interface" />
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={(e) => {
          const p = screenToFrame(e.nativeEvent.locationX, e.nativeEvent.locationY, aspect, vw, vh);
          v.setManualRim(p.x * fw, p.y * fh, fw, fh);
        }}
      />

      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        {v.crop
          ? (() => {
              const s = toScreen({ x1: v.crop.x, y1: v.crop.y, x2: v.crop.x + v.crop.size, y2: v.crop.y + v.crop.size });
              return <View style={[styles.crop, { left: s.x1, top: s.y1, width: s.x2 - s.x1, height: s.y2 - s.y1 }]} />;
            })()
          : null}
        {v.frame?.dets.map((d, i) => {
          const s = toScreen(d);
          return (
            <View key={i} style={[styles.box, { left: s.x1, top: s.y1, width: s.x2 - s.x1, height: s.y2 - s.y1, borderColor: COLORS[d.cls] ?? '#888' }]}>
              <Text variant="label/s" style={styles.white}>
                {d.cls} {Math.round(d.score * 100)}
              </Text>
            </View>
          );
        })}
        {v.threeArc
          ? sampleArc(v.threeArc, 90).map((p, i) => {
              const s = toScreen({ x1: p.x, y1: p.y, x2: p.x, y2: p.y });
              return <View key={`a${i}`} style={[styles.arcDot, { left: s.x1 - 2, top: s.y1 - 2 }]} />;
            })
          : null}
        {/* Poz (RTMPose-t): şutörün iskeleti; Ball AI gibi sarı eklem noktaları */}
        {v.frame?.poses.flatMap((p, pi) => [
          ...SKELETON.filter(([a, b]) => p.kps[a]![2] >= 0.3 && p.kps[b]![2] >= 0.3).map(([a, b], i) => {
            const s1 = toScreen({ x1: p.kps[a]![0], y1: p.kps[a]![1], x2: p.kps[a]![0], y2: p.kps[a]![1] });
            const s2 = toScreen({ x1: p.kps[b]![0], y1: p.kps[b]![1], x2: p.kps[b]![0], y2: p.kps[b]![1] });
            const len = Math.hypot(s2.x1 - s1.x1, s2.y1 - s1.y1);
            const ang = (Math.atan2(s2.y1 - s1.y1, s2.x1 - s1.x1) * 180) / Math.PI;
            return (
              <View
                key={`b${pi}-${i}`}
                style={[styles.bone, { left: (s1.x1 + s2.x1) / 2 - len / 2, top: (s1.y1 + s2.y1) / 2 - 1, width: len, transform: [{ rotate: `${ang}deg` }] }]}
              />
            );
          }),
          ...p.kps.map(([x, y, c], i) => {
            if (c < 0.3 || (i > 0 && i < 5)) return null;
            const s = toScreen({ x1: x, y1: y, x2: x, y2: y });
            return <View key={`k${pi}-${i}`} style={[styles.joint, { left: s.x1 - 4, top: s.y1 - 4 }]} />;
          }),
        ])}
        {last?.shooter?.feetPx.map((p, i) => {
          const s = toScreen({ x1: p.x, y1: p.y, x2: p.x, y2: p.y });
          return <View key={`f${i}`} style={[styles.foot, { left: s.x1 - 5, top: s.y1 - 5 }]} />;
        })}
        {/* Top izi (Ball AI tarzı): şut bitince 2,5 sn şutun izi yeşil (basket) / kırmızı (ıska); yoksa canlı iz turuncu.
            Soluk nokta = kayıp karede parabolle doldurulmuş. */}
        {(last?.trail?.length && v.frame && v.frame.t - last.t < 2500 ? last.trail : (v.engineState?.trail ?? [])).map((p, i, a) => {
          const s = toScreen({ x1: p.x, y1: p.y, x2: p.x, y2: p.y });
          const shot = a === last?.trail;
          const color = shot ? (last.made ? '#3BE37A' : '#FF5A5A') : '#FF8C1A';
          const size = shot ? 8 : 6;
          return (
            <View
              key={`t${i}`}
              style={[styles.dot, { left: s.x1 - size / 2, top: s.y1 - size / 2, width: size, height: size, borderRadius: size / 2, backgroundColor: color, opacity: (p.filled ? 0.45 : 1) * (0.3 + (0.7 * (i + 1)) / a.length) }]}
            />
          );
        })}
      </View>

      <View style={styles.hud} pointerEvents="box-none">
        <Text variant="label/m" style={styles.white}>{st}</Text>
        <Text variant="label/s" style={styles.white}>
          {v.modelVersion} · {fps} kare/sn · tam {ms?.full ?? 0} ms · kırpıntı {ms?.crop ?? 0} ms · kopya {ms?.copy ?? 0} ms · poz {ms?.pose ?? 0} ms
        </Text>
        <Text variant="label/s" style={styles.white}>Motor: {v.engineState?.phase ?? '-'}</Text>
        <Text variant="label/s" style={styles.white}>
          {calibText} · telefon eğimi {tilt ? `${deg(tilt.pitchRad)}° / yatırma ${deg(tilt.rollRad)}°` : 'yok'}
        </Text>
        <Text variant="hud/label" style={styles.white}>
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
        <Btn
          label={vu ? 'Renk: VU' : 'Renk: UV'}
          onPress={() => {
            setVu(!vu);
            v.setVuOrder(!vu);
          }}
        />
        <Btn label="Kapat" onPress={() => router.back()} />
      </View>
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
  dot: { position: 'absolute', width: 6, height: 6, borderRadius: 3, backgroundColor: '#FF5A1F' },
  bone: { position: 'absolute', height: 2, backgroundColor: 'rgba(255,255,255,0.75)' },
  joint: { position: 'absolute', width: 8, height: 8, borderRadius: 4, backgroundColor: '#FFD400' },
  arcDot: { position: 'absolute', width: 4, height: 4, borderRadius: 2, backgroundColor: '#FF3B3B' },
  foot: { position: 'absolute', width: 10, height: 10, borderRadius: 5, backgroundColor: '#00F0FF' },
  hud: { position: 'absolute', top: 12, left: 56, gap: 2, padding: 8, borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.5)' },
  bar: { position: 'absolute', right: 56, bottom: 12, flexDirection: 'row', gap: 8 },
  prompt: { position: 'absolute', alignSelf: 'center', top: '40%', alignItems: 'center', gap: 4, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.65)' },
  btn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.6)' },
});
