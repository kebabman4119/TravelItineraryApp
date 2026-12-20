/**
 * Live mode card on the plan screen: countdown to the deadline (or end of the
 * day), on-time / behind status, and a one-tap "skip to catch up".
 */
import { useEffect, useState } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, View } from 'react-native';
import { Text } from './Text';

import { countdownText, type LiveStatus } from '../core/live';
import { fromMinutes, toMinutes } from '../core/time';
import type { Itinerary } from '../core/types';
import type { LiveClock } from '../state/useLiveClock';
import { colors, fonts } from './theme';


export function LivePanel(props: {
  plan: Itinerary;
  status: LiveStatus;
  clock: LiveClock;
  nameOf: (id: string) => string;
  onSkip: (ids: string[]) => void;
}) {
  const { plan, status, clock } = props;
  const s = plan.settings;
  const d = s.deadline;
  const leaveBy = d ? fromMinutes(toMinutes(d.at) - d.bufferMinutes) : s.endTime;
  const current = status.currentIndex >= 0 ? plan.stops[status.currentIndex] : undefined;
  const first = plan.stops[0];

  // What to do next, in one big line: the moment that matters most right now.
  let kicker: string;
  let big: string;
  if (status.phase === 'not-trip-day') {
    kicker = clock.now.date < s.date ? `${dayLabel(s.date)} · first stop` : 'This day has passed';
    big = first ? `Head out at ${s.startTime}` : `Free from ${s.startTime}`;
  } else if (status.phase === 'before-start') {
    kicker = `Starts in ${countdownText(toMinutes(s.startTime) - status.nowMinutes)}`;
    big = `Head out at ${s.startTime}`;
  } else if (status.phase === 'in-progress' && current) {
    kicker = `Now · ${props.nameOf(current.attractionId)}`;
    big = `Leave at ${current.depart}`;
  } else if (status.phase === 'returning') {
    kicker = `Back to ${d?.returnPointName ?? 'the start'}`;
    big = `Be back by ${fromMinutes(status.projectedEnd)}`;
  } else {
    kicker = `Done · ${clock.now.time}`;
    big = 'That’s the day';
  }
  const sub =
    status.phase === 'not-trip-day'
      ? first
        ? `${props.nameOf(first.attractionId)} at ${first.arrive}. ${clock.now.date < s.date ? 'On the day this bar counts down live.' : ''}`.trim()
        : status.message
      : status.phase === 'finished'
        ? status.message
        : `${status.message} ${d && status.minutesToDeadline !== undefined ? `${cap(d.kind)} in ${countdownText(status.minutesToDeadline)}, back by ${leaveBy}.` : `Day ends in ${countdownText(status.minutesToEnd)}.`}`;
  const dot = status.severity === 'ok' ? colors.glow : status.severity === 'tight' ? colors.sun : '#FF8A7A';

  return (
    <View style={styles.bar}>
      <View style={styles.top}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={styles.kickRow}>
            {status.phase === 'in-progress' || status.phase === 'returning' ? <Pulse color={dot} /> : null}
            <Text style={styles.kicker} numberOfLines={1}>
              {kicker}
            </Text>
          </View>
          <Text style={styles.big} accessibilityRole="header">
            {big}
          </Text>
        </View>
        <View style={styles.sun} accessible accessibilityLabel={`Sunset at ${fromMinutes(plan.sunsetMinutes)}`}>
          <Text style={styles.kicker}>Sunset</Text>
          <Text style={styles.sunTime}>{fromMinutes(plan.sunsetMinutes)}</Text>
        </View>
      </View>
      <Text style={[styles.sub, status.severity !== 'ok' && { color: dot }]} accessibilityLiveRegion="polite">
        {sub}
      </Text>
      {status.suggestSkip.length ? (
        <Pressable style={styles.btn} onPress={() => props.onSkip(status.suggestSkip)} accessibilityRole="button">
          <Text style={styles.btnText}>Skip {status.suggestSkip.map(props.nameOf).join(' and ')} to catch up</Text>
        </Pressable>
      ) : null}
      {status.phase === 'in-progress' ? <Text style={styles.hint}>Tap "Done" on a stop when you leave it.</Text> : null}
    </View>
  );
}

/** A soft breathing dot: the plan is live. */
function Pulse({ color }: { color: string }) {
  const v = useState(() => new Animated.Value(0))[0];
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: 1100, easing: Easing.out(Easing.quad), useNativeDriver: Platform.OS !== 'web' }),
        Animated.timing(v, { toValue: 0, duration: 900, easing: Easing.in(Easing.quad), useNativeDriver: Platform.OS !== 'web' }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [v]);
  return (
    <View style={styles.pulseBox}>
      <Animated.View style={[styles.halo, { backgroundColor: color, opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0] }), transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 2.2] }) }] }]} />
      <View style={[styles.dot, { backgroundColor: color }]} />
    </View>
  );
}

function dayLabel(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
}

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

const styles = StyleSheet.create({
  bar: { backgroundColor: colors.night, borderRadius: 18, paddingHorizontal: 16, paddingVertical: 14, marginTop: 14 },
  top: { flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
  kickRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  kicker: { color: 'rgba(255,255,255,0.72)', fontSize: 12, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase', flexShrink: 1 },
  big: { color: '#fff', fontFamily: fonts.display, fontSize: 32, lineHeight: 37, letterSpacing: -0.6, marginTop: 2 },
  sun: { alignItems: 'flex-end', paddingBottom: 3 },
  sunTime: { color: colors.sun, fontFamily: fonts.display, fontSize: 24, lineHeight: 29 },
  sub: { color: 'rgba(255,255,255,0.86)', fontSize: 14, lineHeight: 20, marginTop: 8 },
  hint: { color: 'rgba(255,255,255,0.6)', fontSize: 12, marginTop: 6 },
  btn: { backgroundColor: colors.primary, borderRadius: 10, minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, marginTop: 10, alignSelf: 'flex-start' },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  pulseBox: { width: 10, height: 10, alignItems: 'center', justifyContent: 'center' },
  halo: { position: 'absolute', width: 10, height: 10, borderRadius: 5 },
  dot: { width: 10, height: 10, borderRadius: 5 },
});
