import { models } from 'react-native-executorch';

// Android: XNNPACK (işlemci, her cihazda) ve Vulkan (ekran kartı). iOS karşılığı model-table.ts.
/* eslint-disable @typescript-eslint/no-require-imports -- Metro varlıkları require ile gömülür */
export const BUNDLED = {
  'YOLO26n-384 CPU': { asset: require('../../../assets/models/android/yolo26n_384_xnnpack_int8.pte'), base: models.objectDetection.YOLO26.NANO.SIZE_384.XNNPACK_INT8 },
  'YOLO26n-640 CPU': { asset: require('../../../assets/models/android/yolo26n_640_xnnpack_int8.pte'), base: models.objectDetection.YOLO26.NANO.SIZE_640.XNNPACK_INT8 },
  'YOLO26n-640 GPU': { asset: require('../../../assets/models/android/yolo26n_640_vulkan_fp16.pte'), base: models.objectDetection.YOLO26.NANO.SIZE_640.VULKAN_FP16 },
  'YOLO26s-640 CPU': { asset: require('../../../assets/models/android/yolo26s_640_xnnpack_int8.pte'), base: models.objectDetection.YOLO26.SMALL.SIZE_640.XNNPACK_INT8 },
  'YOLO26s-640 GPU': { asset: require('../../../assets/models/android/yolo26s_640_vulkan_fp16.pte'), base: models.objectDetection.YOLO26.SMALL.SIZE_640.VULKAN_FP16 },
} as const;
/* eslint-enable @typescript-eslint/no-require-imports */
