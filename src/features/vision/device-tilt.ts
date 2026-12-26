import { Accelerometer } from 'expo-sensors';
import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { gravityFromSensor } from './posture';

// Telefonun eğimi (brief §4.0 adım 3): ivmeölçerden yerçekimi yönü -> arka kameranın aşağı bakış açısı (pitch)
// ve yatırması (roll). Ekran yatay (landscape) varsayılır; görüntünün "aşağısı" cihazın ±x ekseni boyuncadır.
//
// expo-sensors ivmeölçeri g biriminde verir; telefon ekranı yukarı bakarak düz yatarken z ≈ -1, yani okunan vektör
// aşağı yönü gösterir. Arka kameranın optik ekseni cihazın -z eksenidir.

export type Tilt = { pitchRad: number; rollRad: number };

/** Yerçekimi (aşağı) vektöründen kamera eğimi. Ekran yatay; görüntü aşağısı = yerçekiminin cihaz x bileşeni yönü. */
export function tiltFromGravity(g: { x: number; y: number; z: number }): Tilt | null {
  const n = Math.hypot(g.x, g.y, g.z);
  if (n < 0.5 || n > 1.5) return null; // hareket var, ölçüm güvenilmez
  const u = { x: g.x / n, y: g.y / n, z: g.z / n };
  const pitchRad = Math.asin(Math.max(-1, Math.min(1, -u.z)));
  const sx = u.x >= 0 ? 1 : -1;
  // görüntü aşağısı = (sx, 0, 0), görüntü sağı = (0, sx, 0) (sağ elli kamera ekseni, optik eksen -z)
  const rollRad = Math.atan2(u.y * sx, Math.abs(u.x));
  return { pitchRad, rollRad };
}

/** Son ~1 sn'nin ortalama eğimi (100 ms aralıkla). Sensör yoksa null. */
export function useDeviceTilt(active = true): Tilt | null {
  const [tilt, setTilt] = useState<Tilt | null>(null);
  const buf = useRef<Tilt[]>([]);
  useEffect(() => {
    if (!active) return;
    let sub: { remove: () => void } | undefined;
    let cancelled = false;
    void Accelerometer.isAvailableAsync().then((ok) => {
      if (!ok || cancelled) return;
      Accelerometer.setUpdateInterval(100);
      sub = Accelerometer.addListener((g) => {
        // Android'de expo-sensors ters işaretli: iOS işaretine çevir (eskiden Android'de eğim ters ölçülüyordu)
        const t = tiltFromGravity(gravityFromSensor(g, Platform.OS));
        if (!t) return;
        const b = buf.current;
        b.push(t);
        if (b.length > 10) b.shift();
        setTilt({
          pitchRad: b.reduce((s, v) => s + v.pitchRad, 0) / b.length,
          rollRad: b.reduce((s, v) => s + v.rollRad, 0) / b.length,
        });
      });
    });
    return () => {
      cancelled = true;
      sub?.remove();
    };
  }, [active]);
  return tilt;
}
