// Görüntü işleme test ekranı: geliştirmede her zaman, bağımsız test derlemesinde
// EXPO_PUBLIC_VISION_TEST=1 ile açılır. Mağaza derlemesinde kapalı.
export const visionTestEnabled = __DEV__ || process.env.EXPO_PUBLIC_VISION_TEST === '1';
