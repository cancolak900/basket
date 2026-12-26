import { Accelerometer } from 'expo-sensors';
import * as ScreenOrientation from 'expo-screen-orientation';
import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { gravityFromSensor, PostureFilter, uprightRotation, type Posture } from './posture';

export type DevicePosture = {
  /** Kararlı duruş (sensör yoksa ya da henüz ölçülmediyse null: uyarı gösterilmez). */
  posture: Posture | null;
  /** Dik tutan kişinin düz okuması için uyarı içeriğinin dönüşü (derece, saat yönü). */
  rotation: number;
};

/** Telefonun duruşu (100 ms'de bir ivmeölçer; yeni duruş ~1 sn sürünce kabul). */
export function useDevicePosture(active = true): DevicePosture {
  const [state, setState] = useState<DevicePosture>({ posture: null, rotation: 0 });
  const iface = useRef<'left' | 'right'>('left');
  useEffect(() => {
    if (!active) return;
    let sub: { remove: () => void } | undefined;
    let osub: { remove: () => void } | undefined;
    let cancelled = false;
    const f = new PostureFilter();
    const setIface = (o: ScreenOrientation.Orientation) => {
      if (o === ScreenOrientation.Orientation.LANDSCAPE_LEFT) iface.current = 'left';
      else if (o === ScreenOrientation.Orientation.LANDSCAPE_RIGHT) iface.current = 'right';
    };
    void ScreenOrientation.getOrientationAsync().then(setIface);
    osub = ScreenOrientation.addOrientationChangeListener((e) => setIface(e.orientationInfo.orientation));
    void Accelerometer.isAvailableAsync().then((ok) => {
      if (!ok || cancelled) return;
      Accelerometer.setUpdateInterval(100);
      sub = Accelerometer.addListener((raw) => {
        const g = gravityFromSensor(raw, Platform.OS);
        const posture = f.push(g, Date.now());
        const rotation = posture === 'portrait' ? uprightRotation(g, iface.current) : 0;
        setState((s) => (s.posture === posture && s.rotation === rotation ? s : { posture, rotation }));
      });
    });
    return () => {
      cancelled = true;
      sub?.remove();
      osub?.remove();
    };
  }, [active]);
  return state;
}
