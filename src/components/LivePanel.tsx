/**
 * Live mode card on the plan screen: countdown to the deadline (or end of the
 * day), on-time / behind status, and a one-tap "skip to catch up".
 */
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from './Text';

import { countdownText, type LiveStatus } from '../core/live';
import { fromMinutes, toMinutes } from '../core/time';
import type { Itinerary } from '../core/types';
import type { LiveClock } from '../state/useLiveClock';
import { colors, fonts } from './theme';

const TONE = {
  ok: { bg: colors.successBg, fg: colors.successText },
  tight: { bg: colors.warnBg, fg: colors.warnText },
  late: { bg: colors.dangerBg, fg: colors.dangerText },
};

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
  const tone = TONE[status.severity];
  const leaveBy = d ? fromMinutes(toMinutes(d.at) - d.bufferMinutes) : s.endTime;

  if (status.phase === 'not-trip-day') {
    return (
      <Text style={styles.note}>
        {status.message}
        {clock.now.date < s.date
          ? ` On the day, a live card here counts down${d ? ` to your ${d.kind}` : ''}, ticks off stops, and warns you if you fall behind.`
          : ''}
      </Text>
    );
  }

  return (
    <View style={[styles.card, { backgroundColor: tone.bg }]}>
      <View style={styles.row}>
        <Text style={[styles.head, { color: tone.fg }]}>
          {status.phase === 'finished' ? 'Done' : 'Live'} · {clock.now.time}
        </Text>
      </View>
      {status.phase === 'before-start' ? (
        <Text style={[styles.big, { color: tone.fg }]}>Starts in {countdownText(toMinutes(s.startTime) - status.nowMinutes)}</Text>
      ) : status.phase !== 'finished' ? (
        <Text style={[styles.big, { color: tone.fg }]}>
          {d && status.minutesToDeadline !== undefined
            ? `${cap(d.kind)} in ${countdownText(status.minutesToDeadline)}`
            : `Day ends in ${countdownText(status.minutesToEnd)}`}
        </Text>
      ) : null}
      {d && status.phase !== 'finished' ? (
        <Text style={[styles.body, { color: tone.fg }]}>
          Be back at {d.returnPointName} by {leaveBy} ({d.bufferMinutes} min buffer) · {countdownText(status.minutesToEnd)} left
        </Text>
      ) : null}
      <Text style={[styles.status, { color: tone.fg }]} accessibilityLiveRegion="polite">{status.message}</Text>
      {status.suggestSkip.length ? (
        <Pressable
          style={[styles.btn, { backgroundColor: tone.fg }]}
          onPress={() => props.onSkip(status.suggestSkip)}
          accessibilityRole="button"
        >
          <Text style={styles.btnText}>Skip {status.suggestSkip.map(props.nameOf).join(' and ')} to catch up</Text>
        </Pressable>
      ) : null}
      {status.phase === 'in-progress' ? (
        <Text style={[styles.hint, { color: tone.fg }]}>Tap "Done" on a stop when you leave it.</Text>
      ) : null}
    </View>
  );
}

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

const styles = StyleSheet.create({
  note: { fontSize: 13, color: colors.muted, marginTop: 12 },
  card: { borderRadius: 14, padding: 12, marginTop: 12 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  head: { fontWeight: '800', fontSize: 13, color: colors.text, textTransform: 'uppercase', letterSpacing: 0.5 },
  big: { fontSize: 24, fontFamily: fonts.display, marginTop: 4 },
  body: { fontSize: 13, color: colors.text, marginTop: 4 },
  status: { fontSize: 14, fontWeight: '600', marginTop: 8 },
  hint: { fontSize: 12, marginTop: 6, opacity: 0.8 },
  btn: { backgroundColor: colors.primary, borderRadius: 10, minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, marginTop: 10, alignSelf: 'flex-start' },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
});
