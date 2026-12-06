import { Redirect, router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { models, setTelemetryEnabled, useObjectDetector } from 'react-native-executorch';
import ReactNativeBlobUtil from 'react-native-blob-util';
import { Camera, useCameraDevice, useCameraPermission, useFrameOutput } from 'react-native-vision-camera';
import { useResizer } from 'react-native-vision-camera-resizer';
import { createSynchronizable, scheduleOnRN } from 'react-native-worklets';

import { Text } from '@/components/ui/text';
import { useLandscape } from '@/features/play/use-orientation';
import { visionTestEnabled } from '@/features/vision/flags';
import { frameToScreen, screenToFrame } from '@/features/vision/geometry';
import { MODEL_KEYS, useBundledModel, type ModelKey } from '@/features/vision/models';
import { ShotDetector, type Box, type ShotOutcome } from '@/features/vision/shot-detector';

// Görüntü işleme prototipi (docs/09 Aşama 0). Hazır COCO modeliyle kişi + top tespiti,
// çember elle işaretlenir, basit durum makinesi basket/ıska sayar.

// Kütüphanenin anonim indirme sayacını kapat: cihazdan izinsiz istek gitmesin (docs/08).
setTelemetryEnabled(false);

const INPUT = { width: 640, height: 360 }; // modele giden kare (16:9, germe); model kendi boyutuna ayrıca indirger
// "Kare kaydet" bayrağı: JS yazar, kamera iş parçacığı okur (state kapanışına güvenmeden).
const snapFlag = createSynchronizable(false);


// label: 'person', 'ball' (COCO 'sports ball') ya da modelin verdiği diğer sınıf adı (tanı için gösterilir)
type Det = { label: string; score: number; box: Box };
type FrameResult = { dets: Det[]; aspect: number; ms: number; t: number };

export default function DevVision() {
  useLandscape();
  const { hasPermission, requestPermission } = useCameraPermission();
  const device = useCameraDevice('back');
  const [modelKey, setModelKey] = useState<ModelKey>(MODEL_KEYS[0]!);
  const bundled = useBundledModel(modelKey);
  // Yerel yol çözülene kadar yükleme yapma (uzak adrese hiç gidilmez)
  const detector = useObjectDetector(bundled.config ?? models.objectDetection.YOLO26.NANO.SIZE_384.COREML_FP16, { preventLoad: !bundled.config });
  const { resizer } = useResizer({ ...INPUT, channelOrder: 'rgb', dataType: 'uint8', scaleMode: 'stretch', pixelLayout: 'interleaved' });
  const { width: vw, height: vh } = useWindowDimensions();

  const [res, setRes] = useState<FrameResult | null>(null);
  const [fps, setFps] = useState(0);
  const [rim, setRim] = useState<Box | null>(null);
  const [rimW, setRimW] = useState(0.06); // çember genişliği (kare genişliğinin oranı)
  const [tally, setTally] = useState({ made: 0, miss: 0 });
  const [last, setLast] = useState<ShotOutcome | null>(null);
  const [trail, setTrail] = useState<{ x: number; y: number }[]>([]);
  const shots = useRef<ShotDetector | null>(null);
  const frames = useRef({ n: 0, since: 0 });
  const [phase, setPhase] = useState('-');
  // Tanı: modele giden kareyi (yarı çözünürlük, RGB) Documents/frame.rgb olarak kaydet
  const [snapMsg, setSnapMsg] = useState('');
  const snapBusy = useRef(false);
  const saveSnap = useCallback((px: Uint8Array, w: number, h: number) => {
    if (snapBusy.current) return;
    snapBusy.current = true;
    let bin = '';
    for (let i = 0; i < px.length; i += 8192) bin += String.fromCharCode(...px.subarray(i, i + 8192));
    const path = `${ReactNativeBlobUtil.fs.dirs.DocumentDir}/frame-${w}x${h}.rgb`;
    ReactNativeBlobUtil.fs.writeFile(path, btoa(bin), 'base64').finally(() => (snapBusy.current = false)).then(
      () => setSnapMsg(`Kaydedildi: ${w}x${h}`),
      (e: unknown) => setSnapMsg(`Kayıt hatası: ${String(e)}`),
    );
  }, []);

  useEffect(() => {
    if (!hasPermission) void requestPermission();
  }, [hasPermission, requestPermission]);

  const onResult = useCallback((r: FrameResult) => {
    setRes(r);
    const f = frames.current;
    f.n += 1;
    if (!f.since) f.since = r.t;
    if (r.t - f.since >= 1000) {
      setFps(Math.round((f.n * 1000) / (r.t - f.since)));
      f.n = 0;
      f.since = r.t;
    }
    // En güvenli top tespiti
    const ball = r.dets.filter((d) => d.label === 'ball').sort((a, b) => b.score - a.score)[0];
    const c = ball ? { x: (ball.box.x1 + ball.box.x2) / 2, y: (ball.box.y1 + ball.box.y2) / 2, t: r.t } : null;
    if (c) setTrail((tr) => [...tr.slice(-24), { x: c.x, y: c.y }]);
    const out = shots.current?.update(c, r.t);
    setPhase(shots.current?.state ?? '-');
    if (out) {
      setLast(out);
      setTally((s) => (out.made ? { ...s, made: s.made + 1 } : { ...s, miss: s.miss + 1 }));
    }
  }, []);

  const detect = detector.detectObjectsWorklet;
  const frameOutput = useFrameOutput({
    pixelFormat: 'yuv',
    dropFramesWhileBusy: true,
    // Prototipte kareyi donanımda döndür: koordinatlar ekranla aynı yönde gelir.
    enablePhysicalBufferRotation: true,
    onFrameDropped: () => {},
    onFrame(frame) {
      'worklet';
      let resized;
      try {
        if (resizer == null) return;
        const t0 = Date.now();
        resized = resizer.resize(frame);
        const data = new Uint8Array(resized.getPixelBuffer());
        if (snapFlag.getDirty()) {
          snapFlag.setBlocking(false);
          scheduleOnRN(setSnapMsg, 'Kare alındı, kopyalanıyor…');
          const w = INPUT.width / 2;
          const h = INPUT.height / 2;
          const px = new Uint8Array(w * h * 3);
          for (let y = 0; y < h; y++)
            for (let x = 0; x < w; x++)
              for (let c = 0; c < 3; c++) px[(y * w + x) * 3 + c] = data[(y * 2 * INPUT.width + x * 2) * 3 + c]!;
          scheduleOnRN(saveSnap, px, w, h);
        }
        if (detect == null) return;
        const raw = detect({ data, ...INPUT, format: 'rgb', layout: 'hwc' }, { confidenceThreshold: 0.15 });
        const dets: Det[] = [];
        for (const d of raw) {
          const name = String(d.label);
          const label = name === 'sports ball' ? 'ball' : name;
          if (label === 'person' && d.confidence < 0.4) continue;
          const b = d.box as unknown as { xmin: number; ymin: number; xmax: number; ymax: number };
          dets.push({
            label,
            score: d.confidence,
            box: { x1: b.xmin / INPUT.width, y1: b.ymin / INPUT.height, x2: b.xmax / INPUT.width, y2: b.ymax / INPUT.height },
          });
        }
        const t = Date.now();
        scheduleOnRN(onResult, { dets, aspect: frame.width / frame.height, ms: t - t0, t });
      } catch (e) {
        scheduleOnRN(setSnapMsg, `Kare hatası: ${String(e)}`);
      } finally {
        resized?.dispose();
        frame.dispose();
      }
    },
  });

  const aspect = res?.aspect ?? 16 / 9;

  // Çember: ekrana dokunulan nokta merkez olur
  const placeRim = (x: number, y: number, w = rimW) => {
    const c = screenToFrame(x, y, aspect, vw, vh);
    const h = w * 0.25 * aspect; // kare koordinatında basık elips kutusu
    const box = { x1: c.x - w / 2, y1: c.y - h / 2, x2: c.x + w / 2, y2: c.y + h / 2 };
    setRim(box);
    if (shots.current) shots.current.setRim(box);
    else shots.current = new ShotDetector(box);
  };
  const resizeRim = (k: number) => {
    if (!rim) return;
    const w = Math.min(Math.max(rimW * k, 0.015), 0.3);
    setRimW(w);
    const s = frameToScreen(rim, aspect, vw, vh);
    placeRim((s.x1 + s.x2) / 2, (s.y1 + s.y2) / 2, w);
  };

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

  const status = bundled.error
    ? `Model dosyası hatası: ${bundled.error}`
    : detector.error
      ? `Model hatası: ${String(detector.error)}`
      : !detector.isReady
        ? 'Model yükleniyor…'
        : `${modelKey} · ${fps} fps · ${res?.ms ?? 0} ms`;

  return (
    <View style={styles.flex}>
      <Camera style={StyleSheet.absoluteFill} device={device} isActive outputs={[frameOutput]} resizeMode="cover" orientationSource="interface" />
      <Pressable style={StyleSheet.absoluteFill} onPress={(e) => placeRim(e.nativeEvent.locationX, e.nativeEvent.locationY)} />

      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        {res?.dets.map((d, i) => {
          const s = frameToScreen(d.box, aspect, vw, vh);
          return (
            <View key={i} style={[styles.box, { left: s.x1, top: s.y1, width: s.x2 - s.x1, height: s.y2 - s.y1, borderColor: d.label === 'ball' ? '#FF5A1F' : d.label === 'person' ? '#3DD9FF' : '#BBBBBB' }]}>
              <Text variant="label/s" style={styles.white}>
                {d.label} {Math.round(d.score * 100)}
              </Text>
            </View>
          );
        })}
        {trail.map((p, i) => {
          const s = frameToScreen({ x1: p.x, y1: p.y, x2: p.x, y2: p.y }, aspect, vw, vh);
          return <View key={i} style={[styles.dot, { left: s.x1 - 3, top: s.y1 - 3, opacity: (i + 1) / trail.length }]} />;
        })}
        {rim ? (() => {
          const s = frameToScreen(rim, aspect, vw, vh);
          return <View style={[styles.rim, { left: s.x1, top: s.y1, width: s.x2 - s.x1, height: s.y2 - s.y1 }]} />;
        })() : null}
      </View>

      <View style={styles.hud} pointerEvents="box-none">
        <Text variant="label/m" style={styles.white}>{status}</Text>
        <Text variant="label/m" style={styles.white}>
          {rim ? `Durum: ${phase}` : 'Çemberin ortasına dokun'}
        </Text>
        <Text variant="label/s" style={styles.white}>
          {snapMsg ? `${snapMsg} · ` : ''}Görülen: {res?.dets.map((d) => `${d.label} ${Math.round(d.score * 100)}`).join(', ') || '—'}
        </Text>
        <Text variant="hud/label" style={styles.white}>
          Basket {tally.made} · Iska {tally.miss}
        </Text>
        {last ? (
          <Text variant="label/m" style={{ color: last.made ? '#3BE37A' : '#FF5A5A' }}>
            Son: {last.made ? 'BASKET' : `ISKA (${last.reason})`}
          </Text>
        ) : null}
      </View>

      <View style={styles.bar}>
        <Btn label="Çember −" onPress={() => resizeRim(0.85)} />
        <Btn label="Çember +" onPress={() => resizeRim(1.15)} />
        <Btn label="Sıfırla" onPress={() => { setTally({ made: 0, miss: 0 }); setLast(null); setTrail([]); shots.current?.reset(); }} />
        <Btn
          label="Model"
          onPress={() => {
            setModelKey(MODEL_KEYS[(MODEL_KEYS.indexOf(modelKey) + 1) % MODEL_KEYS.length]!);
          }}
        />
        <Btn label="Kare kaydet" onPress={() => { setSnapMsg('Kaydediliyor…'); snapBusy.current = false; snapFlag.setBlocking(true); }} />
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
  dot: { position: 'absolute', width: 6, height: 6, borderRadius: 3, backgroundColor: '#FF5A1F' },
  rim: { position: 'absolute', borderWidth: 2, borderColor: '#3BE37A', borderRadius: 999 },
  hud: { position: 'absolute', top: 12, left: 56, gap: 2, padding: 8, borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.5)' },
  bar: { position: 'absolute', right: 56, bottom: 12, flexDirection: 'row', gap: 8 },
  btn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.6)' },
});
