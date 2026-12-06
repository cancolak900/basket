import { Asset } from 'expo-asset';
import { useEffect, useState } from 'react';
import type { ObjectDetectorModel } from 'react-native-executorch';

import { BUNDLED, TIER } from './model-table';

// Basket motorunun dedektörleri (hoopsight; RF-DETR Nano, Apache-2.0). Şimdilik uygulamaya gömülü;
// sonraki adımda manifest ile uzaktan güncellenecek (hoopsight brief §9.6).
// Çıkış sözleşmesi (§9.1): forward f32[1,3,H,W] -> kutular [N,4] xyxy, skorlar [N], sınıflar [N]; NMS uygulamada.

export const LABELS = ['ball', 'rim', 'backboard', 'net', 'player', '__none_5'] as const;
export type Label = (typeof LABELS)[number];
export { TIER };
export type Role = keyof typeof BUNDLED;

const OPTS = {
  labels: LABELS,
  boxFormat: 'xyxy',
  resizeMode: 'letterbox',
  interpolation: 'linear',
  padValue: 114,
  normalizeOpts: { alpha: 1 / 255, beta: 0 },
  defaultConfidenceThreshold: 0.25,
  defaultIouThreshold: 0.5,
} as const;

export type DetectorConfig = ObjectDetectorModel<'xyxy', Label>;
/** Yol çözülene kadar kancaya verilen yer tutucu (yüklenmez; kütüphane etiketleri baştan okur). */
export const PLACEHOLDER = { modelPath: '', modelOpts: OPTS } as unknown as DetectorConfig;
export const MODEL_VERSION = `${BUNDLED.full.name}${BUNDLED.crop.name !== BUNDLED.full.name ? `+${BUNDLED.crop.name}` : ''}@${TIER}`;

async function localPath(asset: number): Promise<string> {
  const a = await Asset.fromModule(asset).downloadAsync(); // geliştirmede Metro'dan önbelleğe kopyalar; derlemede pakette
  // ExecuTorch düz dosya yolu ister: "file://" öneki akışı bozar
  return decodeURIComponent((a.localUri ?? a.uri).replace(/^file:\/\//, ''));
}

/** Gömülü dedektörlerin yapılandırması; hazır olana kadar null. */
export function useBundledDetectors(): { full: DetectorConfig | null; crop: DetectorConfig | null; error?: string } {
  const [state, setState] = useState<{ full: DetectorConfig | null; crop: DetectorConfig | null; error?: string }>({ full: null, crop: null });
  useEffect(() => {
    let alive = true;
    Promise.all([localPath(BUNDLED.full.asset), localPath(BUNDLED.crop.asset)])
      .then(([f, c]) => alive && setState({ full: { modelPath: f, modelOpts: OPTS } as DetectorConfig, crop: { modelPath: c, modelOpts: OPTS } as DetectorConfig }))
      .catch((e: unknown) => alive && setState({ full: null, crop: null, error: String(e) }));
    return () => {
      alive = false;
    };
  }, []);
  return state;
}
