// iOS: CoreML FP16 (Neural Engine). Tam kare ve pota kırpıntısı aynı 384 modeli kullanır (engine.json roi.tiers.coreml).
// Android karşılığı model-table.android.ts; Metro platforma göre seçer, her derlemeye yalnızca kendi dosyaları girer.
// Model dosyaları git dışında: hoopsight deposundan assets/models/ios altına kopyalanır (docs/09).
/* eslint-disable @typescript-eslint/no-require-imports -- Metro varlıkları require ile gömülür */
const p1 = require('../../../assets/models/ios/p1_nano_v2_coreml_fp16.pte');
export const TIER = 'coreml' as const;
export const BUNDLED = {
  full: { asset: p1, name: 'p1_nano_v2', input: 384 },
  crop: { asset: p1, name: 'p1_nano_v2', input: 384 },
} as const;
/** Poz: RTMPose-t CoreML FP16 (hoopsight tools/pose). */
export const POSE = { asset: require('../../../assets/models/ios/pose_rtmpose_t_coreml_fp16.pte'), name: 'rtmpose_t' } as const;
/* eslint-enable @typescript-eslint/no-require-imports */
