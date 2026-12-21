/**
 * The finished plan's three tabs: Schedule, Map, and Budget & bookings. They sit under the
 * photo and stay at the top while the page scrolls.
 */
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon, type IconName } from './Icon';
import { Text } from './Text';
import { colors, fonts } from './theme';
import { focusRing } from './ui';

export type PlanTab = 'schedule' | 'map' | 'budget';

export const PLAN_TABS: { value: PlanTab; label: string; icon: IconName }[] = [
  { value: 'schedule', label: 'Schedule', icon: 'list-ordered' },
  { value: 'map', label: 'Map', icon: 'map' },
  { value: 'budget', label: 'Budget & bookings', icon: 'wallet' },
];

export function isPlanTab(v: unknown): v is PlanTab {
  return v === 'schedule' || v === 'map' || v === 'budget';
}

export function PlanTabs({ value, onChange }: { value: PlanTab; onChange: (tab: PlanTab) => void }) {
  return (
    <View style={styles.bar} accessibilityRole="tablist">
      {PLAN_TABS.map((t) => {
        const on = t.value === value;
        return (
          <Pressable
            key={t.value}
            onPress={() => onChange(t.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={t.label}
            style={(state) => [styles.tab, t.value === 'budget' && { flex: 1.6 }, on && styles.tabOn, focusRing(state)]}
          >
            <Icon name={t.icon} size={16} color={on ? colors.primary : colors.muted} />
            <Text style={[styles.label, on && styles.labelOn]} numberOfLines={1}>
              {t.label}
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
    backgroundColor: colors.bg,
    borderBottomWidth: 1,
    borderColor: colors.border,
    marginBottom: 4,
  },
  tab: {
    flex: 1,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderBottomWidth: 3,
    borderColor: 'transparent',
    marginBottom: -1,
  },
  tabOn: { borderColor: colors.primary },
  label: { fontSize: 14, fontFamily: fonts.bold, color: colors.muted },
  labelOn: { color: colors.primary },
});
