import * as ScreenOrientation from 'expo-screen-orientation';
import { useEffect } from 'react';

/**
 * B8, B9, B10, B11 yatay; diğer ekranlar dikey (docs/03 §2, docs/06 §1).
 * Ekran açıkken yatay kilitler, çıkarken dikeye döndürür.
 */
// Açık yatay ekran sayısı. Yatay ekrandan yatay ekrana geçerken (doğrulama → oyun) yeni ekran eskisi kapanmadan açılır;
// eskisinin kapanışı dikeye kilitlerse ekran bir an dik dönüp geri yatay dönüyor ve iOS dönüş geçişinde takılabiliyor.
// Dikeye yalnızca son yatay ekran kapanınca dönülür.
let landscapeScreens = 0;

export function useLandscape() {
  useEffect(() => {
    landscapeScreens++;
    void ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE);
    return () => {
      landscapeScreens = Math.max(0, landscapeScreens - 1);
      if (landscapeScreens === 0) void ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP);
    };
  }, []);
}

export function usePortrait() {
  useEffect(() => {
    void ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP);
  }, []);
}
