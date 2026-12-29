import { StyleSheet, View } from 'react-native';

import { Icon, type IconName } from '@/components/icon/icon';
import { useTheme } from '@/theme/theme-provider';

import { Text } from './text';

/** Figma: F4 boş durum / F5 genel hata kartı (kesik çizgili kutu; ikon kutusuz, beyaz çizgi + turuncu vurgu). */
export function EmptyState({ icon, title, body }: { icon: IconName; title: string; body: string }) {
  const { colors } = useTheme();
  return (
    <View accessible accessibilityLabel={`${title}. ${body}`} style={[styles.box, { backgroundColor: colors['surface/raised'], borderColor: colors['border/subtle'] }]}>
      <View style={styles.icon}>
        <Icon name={icon} size={36} color="text/primary" bg="surface/raised" />
      </View>
      <Text variant="title/m" style={styles.center}>
        {title}
      </Text>
      <Text variant="body/s" color="text/secondary" style={styles.center}>
        {body}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', gap: 8, paddingVertical: 32, paddingHorizontal: 24, borderWidth: 1.5, borderStyle: 'dashed' },
  icon: { width: 52, height: 52, borderRadius: 999, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  center: { textAlign: 'center' },
});
