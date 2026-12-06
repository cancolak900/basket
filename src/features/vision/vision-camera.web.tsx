import type { ShotEvent } from './engine';

// Web'de kamera/görüntü işleme yok (expo-router sunucu manifesti sayfaları web'de de yükler).
export function VisionCameraLayer(_: { onShot: (e: ShotEvent) => void }) {
  return null;
}
