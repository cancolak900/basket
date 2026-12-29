import Svg, { Path } from 'react-native-svg';

import { useTheme } from '@/theme/theme-provider';
import type { ColorToken } from '@/theme/tokens';

import { iconPaths, type IconName } from './paths';
import { swishIcons } from './swish-paths';

export type { IconName };

type Props = {
  name: IconName;
  size?: number;
  /** Tasarım token'ı. Token dışı renk gerekiyorsa `rawColor`. */
  color?: ColorToken;
  rawColor?: string;
  /**
   * Swish ikonlarında vurgu rengi (anlamlı tek parça + küçük noktalar). Verilmezse marka turuncusu; ana renk
   * `brand/primary-on` (turuncu zemin) ya da `rawColor` ise ikon tek renk çizilir (vurgu ana renkle aynı).
   */
  accent?: ColorToken | 'same';
  /** Vurgunun altından geçen çizgideki boşluğun rengi (ikonun durduğu zemin). */
  bg?: ColorToken;
};

export function Icon({ name, size = 24, color = 'text/primary', rawColor, accent, bg = 'surface/base' }: Props) {
  const { colors } = useTheme();
  const main = rawColor ?? colors[color];
  const sw = swishIcons[name];
  if (!sw) {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no">
        {iconPaths[name].map((d, i) => (
          <Path key={i} d={d} fill={main} />
        ))}
      </Svg>
    );
  }
  const accToken: ColorToken = accent === undefined || accent === 'same' ? 'brand/primary' : accent;
  // Durum renkleri (yeşil/kırmızı) ve renkli zemindeki ikonlar tek renk.
  const mono = accent === 'same' || (accent === undefined && (rawColor !== undefined || color === 'brand/primary-on' || color === 'text/on-accent' || color === 'text/inverse' || color.startsWith('state/') || color.startsWith('game/')));
  const acc = mono ? main : colors[accToken];
  const line = { fill: 'none', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no">
      {(sw.w ?? []).filter((d) => d !== sw.under).map((d, i) => (
        <Path key={`w${i}`} d={d} stroke={main} strokeOpacity={sw.wOpacity} {...line} />
      ))}
      {(sw.f ?? []).map((d, i) => (
        <Path key={`f${i}`} d={d} fill={main} />
      ))}
      {(sw.o ?? []).map((d, i) => (
        <Path key={`o${i}`} d={d} stroke={acc} {...line} />
      ))}
      {(sw.d ?? []).map((d, i) => (
        <Path key={`d${i}`} d={d} fill={acc} />
      ))}
      {sw.under ? <Path d={sw.under} stroke={colors[bg]} {...line} strokeWidth={4} /> : null}
      {sw.under ? <Path d={sw.under} stroke={main} {...line} /> : null}
    </Svg>
  );
}
