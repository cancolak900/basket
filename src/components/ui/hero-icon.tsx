import { View } from 'react-native';

import { Icon, type IconName } from '@/components/icon/icon';

/** Bilgi ekranlarındaki büyük ikon (A7, A9, B5, B14, F2...). Kutusuz; hata durumunda ikon tümüyle turuncu. */
export function HeroIcon({ icon, tone = 'brand' }: { icon: IconName; tone?: 'brand' | 'error' }) {
  return (
    <View style={{ width: 112, height: 112, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={icon} size={72} color={tone === 'error' ? 'game/invalid' : 'text/primary'} accent={tone === 'error' ? 'same' : undefined} />
    </View>
  );
}
