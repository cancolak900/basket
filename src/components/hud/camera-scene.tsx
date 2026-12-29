import { useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { SvgXml } from 'react-native-svg';

import { courtScene } from './court-scene';

// YER TUTUCU: gerçek kamera önizlemesi yerine gece sahası çizimi (pota, saha çizgileri gerçek ölçülerle perspektifte).

type Props = { width: number; height: number; detected?: boolean; missingRight3?: boolean; missingLeft3?: boolean; showLines?: boolean };

/** detected: tespit edilen çizgiler limon; missingRight3 / missingLeft3: o taraftaki üçlük kesikli (sol turuncu uyarı). */
export function CameraScene({ width, height, detected, missingRight3, missingLeft3, showLines = true }: Props) {
  const xml = useMemo(
    () => courtScene(Math.round(width), Math.round(height), { detected, missingRight3, missingLeft3, showLines }),
    [width, height, detected, missingRight3, missingLeft3, showLines],
  );
  return <SvgXml xml={xml} width={width} height={height} style={StyleSheet.absoluteFill} />;
}
