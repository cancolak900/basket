import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon/icon';
import { useTheme } from '@/theme/theme-provider';

/** Figma: Components / Checkbox. Dokunma alanı satırın tamamı. */
export function Checkbox({ checked, onChange, children, accessibilityLabel }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode; accessibilityLabel: string }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={accessibilityLabel}
      onPress={() => onChange(!checked)}
      style={styles.row}>
      <View
        style={[
          styles.box,
          { backgroundColor: checked ? colors['brand/primary'] : colors['surface/raised'], borderColor: checked ? colors['brand/primary'] : colors['text/tertiary'] },
        ]}>
        {checked ? <Icon name="check" size={16} color="brand/primary-on" /> : null}
      </View>
      <View style={styles.label}>{children}</View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 12, minHeight: 44, alignItems: 'flex-start', paddingTop: 2 },
  box: { width: 22, height: 22, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  label: { flex: 1 },
});
