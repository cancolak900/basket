import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon, type IconName } from '@/components/icon/icon';
import { Text } from '@/components/ui/text';
import { useTheme } from '@/theme/theme-provider';

/** Rota adı → etiket ve ikon. Aktif sekmede Fill ikon (docs/04-tasarim.md §6). */
const TABS: Record<string, { label: string; icon: IconName; activeIcon: IconName }> = {
  '(play)': { label: 'tabs.play', icon: 'basketball', activeIcon: 'basketball-fill' },
  '(rankings)': { label: 'tabs.rankings', icon: 'leaderboard', activeIcon: 'leaderboard-fill' },
  '(duels)': { label: 'tabs.duels', icon: 'duel', activeIcon: 'duel-fill' },
  '(training)': { label: 'tabs.training', icon: 'cone', activeIcon: 'cone-fill' },
};

/** Figma: Components / Tab Bar + Tab Item. */
export function TabBar({ state, descriptors, navigateToTab, insets }: BottomTabBarProps) {
  const { colors } = useTheme();
  const { t } = useTranslation();

  return (
    <View
      style={[
        styles.bar,
        {
          paddingBottom: Math.max(insets.bottom, 10),
          backgroundColor: colors['surface/raised'],
          borderTopColor: colors['border/subtle'],
        },
      ]}>
      {state.routes.map((route, i) => {
        const meta = TABS[route.name];
        if (!meta) return null;
        const active = i === state.index;
        const badge = descriptors[route.key]?.options.tabBarBadge;
        const label = t(meta.label);
        return (
          <Pressable
            key={route.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={badge ? `${label}, ${badge}` : label}
            onPress={() => navigateToTab(route.key)}
            style={styles.item}>
            <View>
              <Icon
                name={active ? meta.activeIcon : meta.icon}
                size={24}
                color={active ? 'brand/primary' : 'text/tertiary'}
              />
              {badge != null ? (
                <View
                  style={[
                    styles.badge,
                    { backgroundColor: colors['brand/primary'], borderColor: colors['surface/raised'] },
                  ]}>
                  <Text variant="label/xs" color="brand/primary-on" style={styles.badgeText}>
                    {String(badge)}
                  </Text>
                </View>
              ) : null}
            </View>
            <Text variant="label/s" color={active ? 'brand/primary' : 'text/tertiary'}>
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 10,
    paddingHorizontal: 16,
    borderTopWidth: 1,
  },
  item: { width: 80, minHeight: 48, alignItems: 'center', gap: 4 },
  badge: {
    position: 'absolute',
    top: -6,
    left: 16,
    minWidth: 18,
    paddingHorizontal: 5,
    borderRadius: 999,
    borderWidth: 2,
    alignItems: 'center',
  },
  badgeText: { fontSize: 10, lineHeight: 12, letterSpacing: 0 },
});
