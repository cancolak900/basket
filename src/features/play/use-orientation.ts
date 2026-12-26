import * as ScreenOrientation from 'expo-screen-orientation';
import { useEffect } from 'react';

/**
 * B8, B9, B10, B11 yatay; diğer ekranlar dikey (docs/03 §2, docs/06 §1).
 * Ekran açıkken yatay kilitler, çıkarken dikeye döndürür.
 */
// Açık yatay ekran sayısı. Yatay ekrandan yatay ekrana geçerken (doğrulama → oyun) eskisinin kapanışı yeni ekranın
// açılışından önce çalışıyor; hemen dikeye kilitlerse 1 ms içinde dikey + yatay istek gidiyor, ekran geçiş animasyonunun
// ortasında dönüp geri dönüyor ve iOS geçişi yarıda kalıyordu (eski ekranın görüntüsü kalıyor, dokunuş çalışmıyor, oyun
// ve kamera arkada çalışıyor). Dikeye dönüş ertelenir; o arada yeni yatay ekran açıldıysa hiç dönülmez.
let landscapeScreens = 0;
const PORTRAIT_DELAY_MS = 500;
// Son istenen kilit: aynı kilit yeniden istenmez (expo-screen-orientation her istekte dönüşü zorluyor).
let current: 'landscape' | 'portrait' | undefined;
function lock(to: 'landscape' | 'portrait') {
  if (current === to) return;
  current = to;
  void ScreenOrientation.lockAsync(to === 'landscape' ? ScreenOrientation.OrientationLock.LANDSCAPE : ScreenOrientation.OrientationLock.PORTRAIT_UP);
}

export function useLandscape() {
  useEffect(() => {
    landscapeScreens++;
    lock('landscape');
    return () => {
      landscapeScreens = Math.max(0, landscapeScreens - 1);
      setTimeout(() => {
        if (landscapeScreens === 0) lock('portrait');
      }, PORTRAIT_DELAY_MS);
    };
  }, []);
}

export function usePortrait() {
  useEffect(() => {
    lock('portrait');
  }, []);
}
