import { useEffect, useMemo } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { setTelemetryEnabled } from 'react-native-executorch';
import { Camera, useCameraPermission } from 'react-native-vision-camera';

import { Text } from '@/components/ui/text';

import type { ShotEvent } from './engine';
import { useShootingCamera } from './shooting-camera';
import { useBasketVision } from './use-basket-vision';
import { ReleaseGauge, VisionOverlay } from './vision-overlay';

// Oyun ekranının gerçek kamera katmanı (deneysel, visionTestEnabled): CameraScene yer tutucusunun yerine geçer.
// Şutları hoopsight motoru sayar ve onShot ile oyun motoruna verir. Bölge kararı saha kalibrasyonu gelene kadar
// oyun tarafında (challenge'da adımın hedef bölgesi) verilir.

setTelemetryEnabled(false);

export function VisionCameraLayer({ onShot }: { onShot: (e: ShotEvent) => void }) {
  const { hasPermission, requestPermission } = useCameraPermission();
  // Ultra geniş lensli arka kamera, 0,7x (tüm sahayı görsün); odak: karedeki iç parametreler ya da ana lens × oran
  const { device, zoom, displayZoom, mainFocal35 } = useShootingCamera();
  const camera = useMemo(() => ({ tilt: null, focal35: mainFocal35, zoom: displayZoom }), [mainFocal35, displayZoom]);
  const v = useBasketVision({ onShot, camera });
  const { width, height } = useWindowDimensions();

  useEffect(() => {
    if (!hasPermission) void requestPermission();
  }, [hasPermission, requestPermission]);

  const msg =
    !hasPermission || !device
      ? 'Kamera bekleniyor'
      : v.status === 'loading'
        ? 'Model yükleniyor…'
        : v.status === 'searching'
          ? 'Pota aranıyor: potayı kadraja al'
          : v.status === 'error'
            ? `Görüntü işleme hatası: ${v.error ?? ''}`
            : null;

  // Kamera yönü telefonun fiziksel duruşundan (orientationSource="device"): "interface" yalnızca telefon fiziksel olarak
  // dönünce güncelleniyor; ekran yataya kodla (expo-screen-orientation) geçince kamera dik yönde takılı kalıyordu (dik 9:16
  // kare, cover ile ortasından kırpılıp yakınlaştırılmış görünüyordu, model de gerilmiş kare görüyordu).
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {hasPermission && device ? (
        <Camera style={StyleSheet.absoluteFill} device={device} zoom={zoom} isActive outputs={[v.frameOutput]} resizeMode="contain" orientationSource="device" />
      ) : (
        <View style={[StyleSheet.absoluteFill, styles.black]} />
      )}
      {v.status === 'tracking' || v.status === 'manual' ? (
        <VisionOverlay
          frame={v.frame}
          liveTrail={v.engineState?.trail}
          rim={v.engineState?.rim ?? v.calib?.rim}
          last={v.events[v.events.length - 1]}
          viewW={width}
          viewH={height}
          showResult={false}
        />
      ) : null}
      {/* Bırakış açısı göstergesi: şuttan sonra 2,6 sn sol altta */}
      <View style={styles.gauge}>
        <ReleaseGauge ev={v.events[v.events.length - 1]} now={v.frame?.t ?? 0} />
      </View>
      {msg ? (
        <View style={styles.pill}>
          <Text variant="label/m" style={styles.white}>
            {msg}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  black: { backgroundColor: '#05070F' },
  white: { color: '#FFFFFF' },
  gauge: { position: 'absolute', left: 60, bottom: 16 },
  pill: { position: 'absolute', top: 16, alignSelf: 'center', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.6)' },
});
