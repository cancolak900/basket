// Android: XNNPACK int8 (işlemci). Tam kare 256, pota kırpıntısı 160 girdi (engine.json roi.tiers.xnnpack).
// Redmi Note 14 Pro: tam kare ~60 ms, kırpıntı ~30 ms; 2 dk sürekli testte kırpıntı 23–28 Hz.
/* eslint-disable @typescript-eslint/no-require-imports -- Metro varlıkları require ile gömülür */
export const TIER = 'xnnpack' as const;
export const BUNDLED = {
  full: { asset: require('../../../assets/models/android/p2_r256_int8_xnnpack.pte'), name: 'p2_r256_int8', input: 256 },
  crop: { asset: require('../../../assets/models/android/p2_r160_int8_xnnpack.pte'), name: 'p2_r160_int8', input: 160 },
} as const;
/* eslint-enable @typescript-eslint/no-require-imports */
