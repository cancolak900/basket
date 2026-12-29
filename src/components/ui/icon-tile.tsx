import { View } from 'react-native';

import { Icon, type IconName } from '@/components/icon/icon';

type Props = {
  icon: IconName;
  tone?: 'neutral' | 'brand' | 'lime';
  size?: number;
};

/** Liste satırlarının ikonu. Kutusuz (2026-12-29 ikon stili): beyaz çizgi + turuncu vurgu; lime tek renk yeşil. */
export function IconTile({ icon, tone = 'neutral', size = 40 }: Props) {
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={icon} size={Math.round(size * 0.6)} color={tone === 'lime' ? 'state/success' : 'text/primary'} accent={tone === 'lime' ? 'same' : undefined} bg="surface/raised" />
    </View>
  );
}
