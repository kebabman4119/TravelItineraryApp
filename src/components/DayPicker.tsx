/**
 * Picking the day and the hours for a planned day.
 *
 * DayStrip: the next two weeks as real dates ("Mon 21"), with small "Today" and "Tomorrow"
 * labels, plus "More dates" for a month calendar. DayBar: the hours as one bar across the day.
 * Drag either end; the shading shows daylight and sunset, and on today the hours already gone
 * are covered and can't be picked.
 */
import { LinearGradient } from 'expo-linear-gradient';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Platform, Pressable, ScrollView, StyleSheet, View, type LayoutChangeEvent } from 'react-native';

import { Icon } from './Icon';
import { Text } from './Text';
import { colors, fonts, radius, space } from './theme';
import { focusRing } from './ui';
import { addDays, fromMinutes } from '../core/time';

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function parts(date: string): { y: number; m: number; d: number; wd: number } {
  const [y, m, d] = date.split('-').map(Number);
  return { y, m, d, wd: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
}

/** "Today", "Tomorrow" or "" for a date, relative to `today`. */
export function relativeDay(date: string, today: string): string {
  return date === today ? 'Today' : date === addDays(today, 1) ? 'Tomorrow' : '';
}

/** "Tomorrow, Monday 21 Dec" / "Saturday 26 Dec". */
export function dayLabel(date: string, today: string): string {
  const p = parts(date);
  const full = `${WEEKDAY_LONG[p.wd]} ${p.d} ${MONTH[p.m - 1]}`;
  const rel = relativeDay(date, today);
  return rel ? `${rel}, ${full}` : full;
}

const STRIP_DAYS = 14;

export function DayStrip({ today, value, onChange }: { today: string; value: string; onChange: (date: string) => void }) {
  const [calendarOpen, setCalendarOpen] = useState(false);
  const days = useMemo(() => Array.from({ length: STRIP_DAYS }, (_, i) => addDays(today, i)), [today]);
  const outside = !days.includes(value);
  return (
    <View>
      <View style={styles.stripHead}>
        <Text style={styles.label}>Day</Text>
        <Pressable
          onPress={() => setCalendarOpen((v) => !v)}
          accessibilityRole="button"
          accessibilityState={{ expanded: calendarOpen }}
          hitSlop={8}
          style={(state) => [styles.moreDates, focusRing(state)]}
        >
          <Icon name="calendar-days" size={15} color={colors.primary} />
          <Text style={styles.moreDatesText}>{calendarOpen ? 'Hide calendar' : 'More dates'}</Text>
        </Pressable>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip} accessibilityRole="radiogroup">
        {(outside ? [value, ...days] : days).map((d) => {
          const p = parts(d);
          const on = d === value;
          const rel = relativeDay(d, today);
          return (
            <View key={d} style={styles.dayCol}>
              <Text style={[styles.rel, on && { color: colors.primary }]} numberOfLines={1}>
                {rel || (outside && d === value ? MONTH[p.m - 1] : ' ')}
              </Text>
              <Pressable
                onPress={() => onChange(d)}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                accessibilityLabel={dayLabel(d, today)}
                style={(state) => [styles.day, on && styles.dayOn, state.pressed && !on && { backgroundColor: colors.selectedBg }, focusRing(state)]}
              >
                <Text style={[styles.wd, on && { color: '#fff' }]}>{WEEKDAY[p.wd]}</Text>
                <Text style={[styles.dn, on && { color: '#fff' }]}>{p.d}</Text>
              </Pressable>
            </View>
          );
        })}
      </ScrollView>
      {calendarOpen ? (
        <MonthCalendar
          today={today}
          value={value}
          onChange={(d) => {
            onChange(d);
            setCalendarOpen(false);
          }}
        />
      ) : null}
    </View>
  );
}

/** A month at a time; days before today can't be picked. Up to a year ahead. */
function MonthCalendar({ today, value, onChange }: { today: string; value: string; onChange: (date: string) => void }) {
  const t = parts(today);
  const v = parts(value);
  const [month, setMonth] = useState({ y: v.y, m: v.m });
  const monthIndex = (x: { y: number; m: number }) => x.y * 12 + x.m - 1;
  const minIdx = monthIndex(t);
  const maxIdx = minIdx + 12;
  const idx = monthIndex(month);
  const step = (dir: 1 | -1) => {
    const n = Math.min(maxIdx, Math.max(minIdx, idx + dir));
    setMonth({ y: Math.floor(n / 12), m: (n % 12) + 1 });
  };
  const first = `${month.y}-${String(month.m).padStart(2, '0')}-01`;
  const lead = parts(first).wd;
  const daysInMonth = new Date(Date.UTC(month.y, month.m, 0)).getUTCDate();
  const cells: (string | undefined)[] = [
    ...Array.from({ length: lead }, () => undefined),
    ...Array.from({ length: daysInMonth }, (_, i) => `${month.y}-${String(month.m).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`),
  ];
  while (cells.length % 7) cells.push(undefined);
  return (
    <View style={styles.cal}>
      <View style={styles.calHead}>
        <Pressable onPress={() => step(-1)} disabled={idx <= minIdx} accessibilityRole="button" accessibilityLabel="Previous month" hitSlop={8} style={(state) => [styles.calNav, idx <= minIdx && { opacity: 0.3 }, focusRing(state)]}>
          <Icon name="chevron-left" size={20} color={colors.text} />
        </Pressable>
        <Text style={styles.calTitle}>
          {MONTH_LONG[month.m - 1]} {month.y}
        </Text>
        <Pressable onPress={() => step(1)} disabled={idx >= maxIdx} accessibilityRole="button" accessibilityLabel="Next month" hitSlop={8} style={(state) => [styles.calNav, idx >= maxIdx && { opacity: 0.3 }, focusRing(state)]}>
          <Icon name="chevron-right" size={20} color={colors.text} />
        </Pressable>
      </View>
      <View style={styles.calRow}>
        {WEEKDAY.map((w) => (
          <Text key={w} style={styles.calWd}>
            {w.slice(0, 2)}
          </Text>
        ))}
      </View>
      {Array.from({ length: cells.length / 7 }, (_, r) => (
        <View key={r} style={styles.calRow}>
          {cells.slice(r * 7, r * 7 + 7).map((d, i) => {
            if (!d) return <View key={i} style={styles.calCell} />;
            const past = d < today;
            const on = d === value;
            return (
              <Pressable
                key={d}
                onPress={() => onChange(d)}
                disabled={past}
                accessibilityRole="button"
                accessibilityLabel={dayLabel(d, today)}
                accessibilityState={{ selected: on, disabled: past }}
                style={(state) => [styles.calCell, on && styles.calOn, focusRing(state)]}
              >
                <Text style={[styles.calDay, past && { color: colors.border }, on && { color: '#fff' }, d === today && !on && { color: colors.primary }]}>{parts(d).d}</Text>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const STEP = 15;
const snap = (m: number) => Math.round(m / STEP) * STEP;

export interface DayBarProps {
  /** Minutes after midnight. */
  start: number;
  end: number;
  onChange: (start: number, end: number) => void;
  /** Earliest start allowed (later than 0 on today). */
  earliest: number;
  lastStart: number;
  lastEnd: number;
  /** Shortest day, in minutes. */
  minGap: number;
  sunrise?: number;
  sunset?: number;
  /** On today: the time now, so the hours before it are covered. */
  now?: number;
  /** The end is set elsewhere (a hard deadline): only the start moves. */
  endLocked?: boolean;
}

const BAR_H = 44;
const KNOB = 26;

export function DayBar({ start, end, onChange, earliest, lastStart, lastEnd, minGap, sunrise, sunset, now, endLocked }: DayBarProps) {
  const [width, setWidth] = useState(0);
  const r0 = Math.min(6 * 60, Math.floor(start / 60) * 60);
  const r1 = 24 * 60;
  const span = r1 - r0;
  const x = (m: number) => (width * (Math.min(r1, Math.max(r0, m)) - r0)) / span;

  // The latest values, for the drag handlers (they're made once).
  const live = useRef({ start, end, width, span, earliest, lastStart, lastEnd, minGap, onChange, endLocked });
  useLayoutEffect(() => {
    live.current = { start, end, width, span, earliest, lastStart, lastEnd, minGap, onChange, endLocked };
  });

  const setStart = (m: number) => {
    const c = live.current;
    const next = Math.min(Math.max(snap(m), c.earliest), c.lastStart, c.end - c.minGap);
    if (next !== c.start) c.onChange(next, c.end);
  };
  const setEnd = (m: number) => {
    const c = live.current;
    if (c.endLocked) return;
    const next = Math.max(Math.min(snap(m), c.lastEnd), c.start + c.minGap);
    if (next !== c.end) c.onChange(c.start, next);
  };
  const setters = useRef({ setStart, setEnd });
  useLayoutEffect(() => {
    setters.current = { setStart, setEnd };
  });

  const makePan = (which: 'start' | 'end') => {
    let base = 0;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponderCapture: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        base = which === 'start' ? live.current.start : live.current.end;
      },
      onPanResponderMove: (_e, g) => {
        const c = live.current;
        if (!c.width) return;
        const m = base + (g.dx / c.width) * c.span;
        if (which === 'start') setters.current.setStart(m);
        else setters.current.setEnd(m);
      },
    });
  };
  const [startPan] = useState(() => makePan('start'));
  const [endPan] = useState(() => makePan('end'));

  const gradient = useMemo(() => daylightGradient(r0, r1, sunrise, sunset), [r0, r1, sunrise, sunset]);
  const ticks = [6, 9, 12, 15, 18, 21, 24].filter((h) => h * 60 >= r0);
  if (r0 < 6 * 60) ticks.unshift(r0 / 60);

  const knob = (which: 'start' | 'end') => {
    const m = which === 'start' ? start : end;
    const locked = which === 'end' && endLocked;
    const handlers = which === 'start' ? startPan.panHandlers : endPan.panHandlers;
    const adjust = (dir: 1 | -1) => (which === 'start' ? setStart(start + dir * STEP) : setEnd(end + dir * STEP));
    return (
      <View
        {...(locked ? {} : handlers)}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={which === 'start' ? 'Start time' : 'End time'}
        accessibilityValue={{ text: fromMinutes(m) }}
        accessibilityActions={locked ? [] : [{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => adjust(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
        style={[styles.knobHit, { left: x(m) - 22 }, Platform.OS === 'web' ? ({ cursor: locked ? 'default' : 'grab', touchAction: 'none' } as object) : null]}
      >
        <View style={[styles.knob, locked && { backgroundColor: colors.muted }]} />
      </View>
    );
  };

  return (
    <View
      onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
      style={[styles.bar, Platform.OS === 'web' ? ({ userSelect: 'none' } as object) : null]}
    >
      <Pressable
        onPress={(e) => {
          if (!width) return;
          const m = r0 + (e.nativeEvent.locationX / width) * span;
          // A tap moves whichever end is nearer.
          if (endLocked || Math.abs(m - start) <= Math.abs(m - end)) setStart(m);
          else setEnd(m);
        }}
        accessible={false}
        style={styles.track}
      >
        <LinearGradient colors={gradient.colors} locations={gradient.locations} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
        {now !== undefined && now > r0 ? (
          <View pointerEvents="none" style={[styles.past, { width: x(now) }]} />
        ) : null}
        {sunset !== undefined && sunset > r0 ? (
          <View pointerEvents="none" style={[styles.sunMark, { left: x(sunset) - 8 }]}>
            <Icon name="sunset" size={16} color={colors.primaryDark} />
          </View>
        ) : null}
        <View pointerEvents="none" style={[styles.sel, { left: x(start), width: Math.max(0, x(end) - x(start)) }]} />
      </Pressable>
      {now !== undefined && now > r0 ? (
        <View pointerEvents="none" style={[styles.nowLine, { left: x(now) - 1 }]}>
          {x(start) - x(now) > 30 || x(now) > 40 ? <Text style={[styles.nowText, x(start) - x(now) <= 30 && { top: -16, right: -12 }]}>Now</Text> : null}
        </View>
      ) : null}
      {width ? knob('start') : null}
      {width ? knob('end') : null}
      <View style={styles.ticks} pointerEvents="none">
        {ticks.map((h) => (
          <Text key={h} style={[styles.tick, { left: x(h * 60) - 12 }]}>
            {String(h).padStart(2, '0')}
          </Text>
        ))}
      </View>
    </View>
  );
}

/** Night blue, dawn, warm day, golden hour, dusk: colors along the bar from sunrise and sunset. */
function daylightGradient(r0: number, r1: number, sunrise = 7 * 60, sunset = 19 * 60): { colors: [string, string, ...string[]]; locations: [number, number, ...number[]] } {
  const at = (m: number) => Math.min(1, Math.max(0, (m - r0) / (r1 - r0)));
  const stops: [number, string][] = [
    [at(sunrise - 60), '#3B3352'],
    [at(sunrise), '#E8DDEA'],
    [at(sunrise + 90), '#FFF4E0'],
    [at(sunset - 90), '#FCE9CC'],
    [at(sunset), '#F2B98B'],
    [at(sunset + 50), '#3B3352'],
    [1, '#231C2E'],
  ];
  // Locations must not go backwards.
  let last = 0;
  const fixed = stops.map(([l, c]) => {
    last = Math.max(last, l);
    return [last, c] as [number, string];
  });
  return {
    colors: fixed.map((s) => s[1]) as [string, string, ...string[]],
    locations: fixed.map((s) => s[0]) as [number, number, ...number[]],
  };
}

const styles = StyleSheet.create({
  stripHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  label: { fontSize: 12, fontFamily: fonts.bold, color: colors.muted, letterSpacing: 0.6, textTransform: 'uppercase' },
  moreDates: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 32 },
  moreDatesText: { fontSize: 13, fontFamily: fonts.bold, color: colors.primary },
  strip: { gap: 8, paddingRight: space.lg },
  dayCol: { width: 56, alignItems: 'stretch' },
  rel: { fontSize: 10.5, fontFamily: fonts.bold, color: colors.muted, textAlign: 'center', height: 15 },
  day: {
    marginTop: 3,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    alignItems: 'center',
    paddingVertical: 7,
    minHeight: 56,
  },
  dayOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  wd: { fontSize: 12, fontFamily: fonts.semibold, color: colors.muted },
  dn: { fontSize: 21, fontFamily: fonts.display, color: colors.text, marginTop: 1 },
  cal: { marginTop: space.md, padding: space.md, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  calHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  calNav: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20 },
  calTitle: { fontSize: 16, fontFamily: fonts.display, color: colors.text },
  calRow: { flexDirection: 'row' },
  calWd: { flex: 1, textAlign: 'center', fontSize: 11, fontFamily: fonts.bold, color: colors.muted, paddingVertical: 4 },
  calCell: { flex: 1, aspectRatio: 1, maxHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22 },
  calOn: { backgroundColor: colors.primary },
  calDay: { fontSize: 15, fontFamily: fonts.semibold, color: colors.text },
  bar: { height: BAR_H + 30, marginTop: 14 },
  track: { position: 'absolute', left: 0, right: 0, top: 0, height: BAR_H, borderRadius: radius.md, overflow: 'hidden' },
  past: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: 'rgba(251,247,241,0.82)' },
  sunMark: { position: 'absolute', top: 4 },
  sel: { position: 'absolute', top: 0, bottom: 0, borderWidth: 3, borderColor: colors.primary, borderRadius: radius.md, backgroundColor: 'rgba(180,70,47,0.14)' },
  nowLine: { position: 'absolute', top: -4, height: BAR_H + 8, borderLeftWidth: 2, borderColor: colors.text },
  nowText: { position: 'absolute', top: BAR_H / 2 - 8, right: 4, fontSize: 10.5, fontFamily: fonts.bold, color: colors.muted },
  knobHit: { position: 'absolute', top: BAR_H / 2 - 22, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  knob: {
    width: KNOB,
    height: KNOB,
    borderRadius: KNOB / 2,
    backgroundColor: colors.primary,
    borderWidth: 3,
    borderColor: '#fff',
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  ticks: { position: 'absolute', left: 0, right: 0, top: BAR_H + 8, height: 16 },
  tick: { position: 'absolute', width: 24, textAlign: 'center', fontSize: 11, fontFamily: fonts.semibold, color: colors.muted },
});
