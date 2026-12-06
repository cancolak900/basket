import { models } from 'react-native-executorch';

// iOS: CoreML (Neural Engine). Android karşılığı model-table.android.ts — Metro platforma göre seçer,
// her derlemeye yalnızca kendi platformunun dosyaları girer.
/* eslint-disable @typescript-eslint/no-require-imports -- Metro varlıkları require ile gömülür */
export const BUNDLED = {
  'YOLO26n-384': { asset: require('../../../assets/models/ios/yolo26n_384_coreml_fp16.pte'), base: models.objectDetection.YOLO26.NANO.SIZE_384.COREML_FP16 },
  'YOLO26n-640': { asset: require('../../../assets/models/ios/yolo26n_640_coreml_fp16.pte'), base: models.objectDetection.YOLO26.NANO.SIZE_640.COREML_FP16 },
  'YOLO26s-640': { asset: require('../../../assets/models/ios/yolo26s_640_coreml_fp16.pte'), base: models.objectDetection.YOLO26.SMALL.SIZE_640.COREML_FP16 },
  'YOLO26m-640': { asset: require('../../../assets/models/ios/yolo26m_640_coreml_fp16.pte'), base: models.objectDetection.YOLO26.MEDIUM.SIZE_640.COREML_FP16 },
  'SSDLite-320': {
    asset: require('../../../assets/models/ios/ssdlite320_mobilenet_v3_large_coreml_fp16.pte'),
    base: models.objectDetection.SSDLITE320_MOBILENET_V3_LARGE.COREML_FP16,
  },
} as const;
/* eslint-enable @typescript-eslint/no-require-imports */
