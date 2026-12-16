// Android: XNNPACK int8 (işlemci). Tam kare 256, pota kırpıntısı 160 girdi (engine.json roi.tiers.xnnpack).
// Model: p1_v2 (panya + çember/file, 2026-12-08). Redmi Note 14 Pro (p1_v1 ile ölçüldü, mimari aynı): tam kare ~60 ms, kırpıntı ~30 ms; 2 dk sürekli testte kırpıntı 23–28 Hz.
/* eslint-disable @typescript-eslint/no-require-imports -- Metro varlıkları require ile gömülür */
export const TIER = 'xnnpack' as const;
export const BUNDLED = {
  full: { asset: require('../../../assets/models/android/p1v2_r256_int8_xnnpack.pte'), name: 'p1v2_r256_int8', input: 256 },
  crop: { asset: require('../../../assets/models/android/p1v2_r160_int8_xnnpack.pte'), name: 'p1v2_r160_int8', input: 160 },
} as const;
/** Poz: RTMPose-t XNNPACK fp32 (hoopsight tools/pose). */
export const POSE = { asset: require('../../../assets/models/android/pose_rtmpose_t_xnnpack_fp32.pte'), name: 'rtmpose_t' } as const;
/* eslint-enable @typescript-eslint/no-require-imports */
