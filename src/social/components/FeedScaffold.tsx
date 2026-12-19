/** Shared bits for the city and place feeds: the sort switch, the clock, the empty state, the post button. */
import { useContext, useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { Icon } from '../../components/Icon';
import { Segmented } from '../../components/Segmented';
import { Text } from '../../components/Text';
import { colors, space } from '../../components/theme';
import { Button } from '../../components/ui';
import type { SortMode } from '../feed';

export const SORTS: { value: SortMode; label: string }[] = [
  { value: 'latest', label: 'Latest' },
  { value: 'top', label: 'Most helpful' },
  { value: 'now', label: 'Happening now' },
];

export function SortSwitch({ value, onChange }: { value: SortMode; onChange: (m: SortMode) => void }) {
  return <Segmented options={SORTS} value={value} onChange={onChange} />;
}

/** The current time, ticking each minute, so "5 min ago" and "ends in" stay right. */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

export function EmptyFeed({ mode, children }: { mode: SortMode; children?: ReactNode }) {
  return (
    <View style={styles.empty}>
      <Icon name={mode === 'now' ? 'zap' : 'message-square'} size={34} color={colors.muted} />
      <Text style={styles.emptyTitle}>{mode === 'now' ? 'Nothing live right now' : 'No posts yet'}</Text>
      <Text style={styles.emptyText}>
        {mode === 'now'
          ? 'Seeing a street show, a long line or a sunset worth catching? Tell people while it lasts.'
          : 'Be the first: rate a place, share a photo, or say what is going on.'}
      </Text>
      {children}
    </View>
  );
}

/** The pinned "Post" button at the bottom of a feed. */
export function PostBar({ label, onPress }: { label: string; onPress: () => void }) {
  const insets = useContext(SafeAreaInsetsContext) ?? { bottom: 0 };
  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, space.md) }]}>
      <View style={styles.barInner}>
        <Button title={label} icon="plus" onPress={onPress} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  empty: { alignItems: 'center', paddingVertical: space.xxl, paddingHorizontal: space.lg },
  emptyTitle: { fontWeight: '700', fontSize: 17, color: colors.text, marginTop: space.md },
  emptyText: { color: colors.muted, textAlign: 'center', marginTop: space.xs, maxWidth: 380, fontSize: 15 },
  bar: { borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.bg, paddingTop: space.md, paddingHorizontal: space.lg },
  barInner: { width: '100%', maxWidth: 640, alignSelf: 'center' },
});
