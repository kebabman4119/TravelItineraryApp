/**
 * The bar at the bottom of the app: Plan, Live and Saved days. Live keeps its own dark look,
 * so it never blends into planning ahead (it only starts when you pick it).
 */
import { router, usePathname } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon, type IconName } from './Icon';
import { Text } from './Text';
import { colors, fonts } from './theme';
import { focusRing } from './ui';
import { likedIds } from '../core/scoring';
import { useTrip } from '../state/TripContext';

export type BarTab = 'plan' | 'live' | 'saved';

const LIVE_ROUTES = ['/go', '/now'];
const SAVED_ROUTES = ['/saved'];
/** Pages that stand on their own: a day someone shared, and the Google photos settings. */
const NO_BAR = ['/shared', '/google'];

/** Which tab a page belongs to. Interests and swiping belong to Live when they're setting up a live day. */
export function barTabFor(pathname: string, liveTrip = false): BarTab | undefined {
  if (NO_BAR.includes(pathname)) return undefined;
  if (liveTrip && (pathname === '/taste' || pathname === '/swipe')) return 'live';
  if (LIVE_ROUTES.includes(pathname)) return 'live';
  if (SAVED_ROUTES.includes(pathname)) return 'saved';
  return 'plan';
}

const TABS: { value: BarTab; label: string; icon: IconName }[] = [
  { value: 'plan', label: 'Plan', icon: 'compass' },
  { value: 'live', label: 'Live', icon: 'navigation' },
  { value: 'saved', label: 'Saved days', icon: 'bookmark' },
];

export function BottomBar({ bottomInset }: { bottomInset: number }) {
  const pathname = usePathname();
  const trip = useTrip();
  const live = trip.settings?.mode === 'live';
  const active = barTabFor(pathname, live);
  if (!active) return null;
  const dark = active === 'live';
  const likes = likedIds(trip.profile).length;

  const go = (tab: BarTab) => {
    if (tab === active) {
      // Tapping Plan again from inside a day goes back to the start of planning.
      if (tab === 'plan' && pathname !== '/') router.navigate('/');
      return;
    }
    if (tab === 'plan') router.navigate(trip.settings && !live && likes > 0 ? '/plan' : '/');
    else if (tab === 'live') router.navigate(live && likes > 0 ? '/now' : '/go');
    else router.navigate('/saved');
  };

  return (
    <View style={[styles.bar, dark && styles.barDark, { paddingBottom: Math.max(bottomInset, 6) }]} accessibilityRole="tablist">
      {TABS.map((t) => {
        const on = t.value === active;
        const tint = on ? (dark ? colors.glow : colors.primary) : dark ? '#A89A8E' : colors.muted;
        return (
          <Pressable
            key={t.value}
            onPress={() => go(t.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={t.value === 'live' && live && !on ? 'Live, a live day is running' : t.label}
            style={(state) => [styles.tab, focusRing(state)]}
          >
            <View style={[styles.pill, on && { backgroundColor: dark ? '#2A3A2F' : colors.selectedBg }]}>
              <Icon name={t.icon} size={20} color={tint} />
              {t.value === 'live' && live && !on ? <View style={[styles.dot, dark && { borderColor: colors.night }]} /> : null}
            </View>
            <Text style={[styles.label, { color: tint }]}>{t.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    backgroundColor: colors.card,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingTop: 6,
    paddingHorizontal: 12,
  },
  barDark: { backgroundColor: colors.night, borderColor: '#2E2620' },
  tab: { flex: 1, alignItems: 'center', minHeight: 50, justifyContent: 'center' },
  pill: { width: 58, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  dot: { position: 'absolute', top: 3, right: 14, width: 9, height: 9, borderRadius: 5, backgroundColor: colors.like, borderWidth: 2, borderColor: colors.card },
  label: { fontSize: 12, fontFamily: fonts.semibold, marginTop: 3 },
});
