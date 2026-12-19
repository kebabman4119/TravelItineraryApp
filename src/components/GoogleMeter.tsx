/** Shows this month's Google Places usage against the free allowance. */
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from './Text';
import { useSyncExternalStore } from 'react';

import { currentUsage, meter, worstState, type MeterRow } from '../core/googlePlaces';
import { getGoogleState, subscribeGoogle } from '../services/googlePlaces';
import { colors } from './theme';

const TONE = { ok: colors.primary, warn: colors.warn, stopped: colors.dangerText } as const;

export function useMeter() {
  const s = useSyncExternalStore(subscribeGoogle, getGoogleState);
  const rows = meter(currentUsage(s.usage), s.settings);
  return { state: s, rows, worst: worstState(rows) };
}

export function MeterBars({ rows }: { rows: MeterRow[] }) {
  return (
    <View>
      {rows.map((r) => (
        <View key={r.sku} style={{ marginBottom: 10 }} accessible accessibilityLabel={`${r.label}: ${r.used} of ${r.free} free this month. ${r.state === 'stopped' ? 'Stopped at your limit.' : r.state === 'warn' ? 'Getting close.' : ''}`}>
          <View style={styles.rowTop}>
            <Text style={styles.label}>{r.label}</Text>
            <Text style={[styles.count, { color: TONE[r.state] }]}>{r.used.toLocaleString()} / {r.free.toLocaleString()} free</Text>
          </View>
          <View style={styles.track}>
            <View style={[styles.fill, { width: `${Math.min(100, r.share * 100)}%`, backgroundColor: TONE[r.state] }]} />
            {/* the stop-at limit */}
            <View style={[styles.capMark, { left: `${Math.min(100, (r.cap / r.free) * 100)}%` }]} />
          </View>
          <Text style={styles.small}>
            {r.state === 'stopped'
              ? `Stopped at your limit of ${r.cap.toLocaleString()}. Free photos are used instead until next month.`
              : r.state === 'warn'
                ? `Getting close: ${Math.round(r.share * 100)}% of the free amount. The app stops at ${r.cap.toLocaleString()}.`
                : `${Math.round(r.share * 100)}% used. The app stops at ${r.cap.toLocaleString()}.`}
            {r.overUsd > 0 ? ` Estimated charge: $${r.overUsd.toFixed(2)}.` : ''}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** One tappable line for the setup and swipe screens; hidden until a key is saved. */
export function GoogleMeterChip() {
  const { state, rows, worst } = useMeter();
  if (!state.key) return null;
  const top = rows.reduce((a, b) => (b.share > a.share ? b : a));
  return (
    <Pressable onPress={() => router.push('/google')} accessibilityRole="button" accessibilityLabel="Google Places usage" style={[styles.chip, { borderColor: TONE[worst] }]}>
      <Text style={[styles.chipText, { color: TONE[worst] }]}>
        {state.problem ? 'Google photos paused' : worst === 'stopped' ? 'Google photos stopped (limit reached)' : worst === 'warn' ? 'Google usage high' : 'Google usage'}
        {' · '}{Math.round(top.share * 100)}% of free
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  rowTop: { flexDirection: 'row', justifyContent: 'space-between' },
  label: { fontSize: 13, fontWeight: '600', color: colors.text, flex: 1 },
  count: { fontSize: 13, fontWeight: '700' },
  track: { height: 12, borderRadius: 6, backgroundColor: colors.surface, marginTop: 4, overflow: 'hidden' },
  fill: { height: 12, borderRadius: 6 },
  capMark: { position: 'absolute', top: 0, bottom: 0, width: 2, backgroundColor: colors.text, opacity: 0.6 },
  small: { fontSize: 12, color: colors.muted, marginTop: 3 },
  chip: { alignSelf: 'flex-start', borderWidth: 1.5, borderRadius: 999, paddingHorizontal: 12, minHeight: 36, justifyContent: 'center', marginTop: 8, marginRight: 8 },
  chipText: { fontSize: 12, fontWeight: '700' },
});
