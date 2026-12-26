import { useMemo } from 'react';
import { Platform } from 'react-native';
import { useCameraDevice, type CameraDevice } from 'react-native-vision-camera';

import { deviceFocal35 } from './camera-focal';

/**
 * Şut kamerası: ultra geniş lensi de içeren arka kamera, 0,7x.
 *
 * 1x'te (~70° yatay, ~43° dikey) önerilen yerden (üçlük çizgisinin 1–2 m gerisi, potaya ~9 m) topun tepesi kadrajın üst
 * kenarına düşüyor, kenardaki şutör kadrajdan çıkabiliyor. 0,7x ~93° / ~61° görür; top 9 m'de ~24 px'ten ~17 px'e
 * küçülür (algılanır boyutta). Ultra geniş lens yoksa 1x.
 *
 * Yakınlaştırma ölçeği: iOS'ta sanal (çok lensli) kamerada ham değer 1 = en geniş lens (ultra geniş, ekranda 0,5x),
 * ilk lens geçişi = ana lens (ekranda 1x). Android'de (CameraX) değer doğrudan ekrandaki orandır.
 */
export const SHOOTING_ZOOM = 0.7;

export type ShootingCamera = {
  device: CameraDevice | undefined;
  /** Kameraya verilecek ham yakınlaştırma (undefined: dokunma). */
  zoom: number | undefined;
  /** Ekrandaki oran (0,7 ya da 1). */
  displayZoom: number;
  /** Ana (1x) lensin 35 mm karşılığı (iOS); Android'de bilinmiyor. */
  mainFocal35: number | undefined;
};

export function shootingZoom(device: CameraDevice | undefined, target = SHOOTING_ZOOM): Pick<ShootingCamera, 'zoom' | 'displayZoom'> {
  if (!device) return { zoom: undefined, displayZoom: 1 };
  const hasUltra = device.physicalDevices.some((d) => d.type === 'ultra-wide-angle');
  // Ana lensin (1x) ham değeri
  const neutral = Platform.OS === 'ios' && hasUltra ? (device.zoomLensSwitchFactors[0] ?? 1) : 1;
  const raw = Math.max(device.minZoom, Math.min(device.maxZoom, target * neutral));
  return { zoom: raw, displayZoom: raw / neutral };
}

export function useShootingCamera(): ShootingCamera {
  const device = useCameraDevice('back', { physicalDevices: ['ultra-wide-angle', 'wide-angle'] });
  return useMemo(() => {
    const main = device?.physicalDevices.find((d) => d.type === 'wide-angle');
    return { device, ...shootingZoom(device), mainFocal35: deviceFocal35(main?.focalLength ?? device?.focalLength) };
  }, [device]);
}
