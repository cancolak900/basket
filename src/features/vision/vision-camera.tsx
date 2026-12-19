import { useEffect, useMemo } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { setTelemetryEnabled } from 'react-native-executorch';
import { Camera, useCameraDevice, useCameraPermission } from 'react-native-vision-camera';

import { Text } from '@/components/ui/text';

import type { ShotEvent } from './engine';
import { useBasketVision } from './use-basket-vision';
import { VisionOverlay } from './vision-overlay';

// Oyun ekranının gerçek kamera katmanı (deneysel, visionTestEnabled): CameraScene yer tutucusunun yerine geçer.
// Şutları hoopsight motoru sayar ve onShot ile oyun motoruna verir. Bölge kararı saha kalibrasyonu gelene kadar
// oyun tarafında (challenge'da adımın hedef bölgesi) verilir.

setTelemetryEnabled(false);

export function VisionCameraLayer({ onShot }: { onShot: (e: ShotEvent) => void }) {
  const { hasPermission, requestPermission } = useCameraPermission();
  const device = useCameraDevice('back');
  // Odak: iOS'ta karedeki iç parametrelerden, yoksa cihazın 35 mm karşılığından (bırakış açısı ve yüksekliği için)
  const camera = useMemo(() => ({ tilt: null, focal35: device?.focalLength }), [device?.focalLength]);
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

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {hasPermission && device ? (
        <Camera style={StyleSheet.absoluteFill} device={device} isActive outputs={[v.frameOutput]} resizeMode="cover" orientationSource="interface" />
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
  pill: { position: 'absolute', top: 16, alignSelf: 'center', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.6)' },
});
