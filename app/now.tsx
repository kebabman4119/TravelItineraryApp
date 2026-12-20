/**
 * Live mode, the Now screen: kept apart from the planner. It leads with where you
 * should be right now (on the way to a place, or at it and when to leave), then the
 * next stop and how to get there, then a quieter list of what comes after.
 * Running late or skipping a stop re-times everything from the current moment.
 */
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, Animated, Easing, Image, Platform, Pressable, StyleSheet, View } from 'react-native';

import { cautionStyle } from '../src/components/CautionBadge';
import { Icon, VEHICLE_ICON, type IconName } from '../src/components/Icon';
import { Leg } from '../src/components/LegView';
import { PlaceArt } from '../src/components/PlaceArt';
import { PrimaryButton } from '../src/components/PrimaryButton';
import { Text } from '../src/components/Text';
import { CATEGORY_STYLE, colors, fonts, radius, shadow, space } from '../src/components/theme';
import { Centered, Notice, Screen, Toast, focusRing } from '../src/components/ui';
import { endPointOf } from '../src/core/endPoint';
import { countdownText, joinNames, LIVE_START_ID, liveDay, whenText, type LiveDay, type LiveStop } from '../src/core/live';
import { formatDuration, fromMinutes } from '../src/core/time';
import { segmentHead } from '../src/core/transitRides';
import type { Attraction, NeighborhoodProperties, RouteLeg } from '../src/core/types';
import { useTrip } from '../src/state/TripContext';
import { useLiveClock } from '../src/state/useLiveClock';
import { useStreetRoutes } from '../src/state/useStreetRoutes';
import { useTransitRides } from '../src/state/useTransitRides';

export default function Now() {
  const trip = useTrip();
  const { settings, data, plan, byId } = trip;
  const clock = useLiveClock(data?.destination.timeZone);
  // Real walking routes and transit lines, as on the plan, so times here are the real ones.
  useStreetRoutes(plan, trip.streetLegs, trip.addStreetLegs);
  const transit = useTransitRides(plan, trip.transitRides, trip.addTransitRides);
  const [toast, setToastState] = useState<{ text: string; undo: () => void }>();
  const dismissToast = useCallback(() => setToastState(undefined), []);
  const day = useMemo(() => (plan ? liveDay(plan, trip.doneAt, clock.now, byId) : undefined), [plan, trip.doneAt, clock.now, byId]);

  // The first time the Now screen opens on the day, after the start time, counts as setting off.
  const { markDone } = trip;
  const startedAt = trip.doneAt[LIVE_START_ID];
  useEffect(() => {
    if (!settings || !day || startedAt || day.phase === 'not-trip-day' || day.phase === 'before-start') return;
    if (day.currentIndex === 0) markDone(LIVE_START_ID, clock.now.time);
  }, [settings, day, startedAt, markDone, clock.now.time]);

  if (!trip.ready || (settings && !data)) {
    return (
      <Centered>
        <ActivityIndicator />
      </Centered>
    );
  }
  if (!settings || !plan || !data || !day) {
    return (
      <Centered>
        <Text style={[styles.muted, { marginBottom: space.lg, textAlign: 'center' }]}>Nothing live yet. Start from where you are.</Text>
        <PrimaryButton title="Go live" onPress={() => router.replace('/go')} />
      </Centered>
    );
  }

  const nameOf = (id: string) => byId.get(id)?.name ?? id;
  const nb = (id?: string) => (id ? data.neighborhoods.features.find((f) => f.properties.id === id)?.properties : undefined);
  const now = day.nowMinutes;
  const cur = day.rest[0];
  const next = day.rest[1];
  const later = day.rest.slice(2);
  const end = endPointOf(settings);

  const done = (id: string) => {
    markDone(id, clock.now.time);
    setToastState({ text: `${nameOf(id)} done.`, undo: () => trip.undoDone(id) });
  };
  const skip = (ids: string[]) => {
    trip.skipStops(plan, ids);
    setToastState({ text: `Skipped ${joinNames(ids.map(nameOf))}. The rest of the day moved up.`, undo: () => trip.undoEdit() });
  };

  return (
    <Screen
      overlay={<Toast message={toast?.text} actionLabel={toast ? 'Undo' : undefined} onAction={toast?.undo} onDismiss={dismissToast} />}
    >
      <StatusLine day={day} city={data.destination.name} time={clock.now.time} />

      {day.phase === 'not-trip-day' ? (
        <NowCard kicker={clock.now.date < settings.date ? 'Not today' : 'This day has passed'} title={`This live day was for ${settings.date}`}>
          <PrimaryButton title="Start a new live day" onPress={() => router.replace('/go')} />
        </NowCard>
      ) : day.phase === 'before-start' ? (
        <NowCard kicker={`Starts in ${countdownText(toStart(settings.startTime) - now)}`} title={`Set off at ${settings.startTime}`}>
          {cur ? <Text style={styles.cardSub}>First: {nameOf(cur.attractionId)}</Text> : null}
          <ActionRow>
            <ActionButton icon="arrow-right" label="Set off now" primary onPress={() => markDone(LIVE_START_ID, clock.now.time)} />
          </ActionRow>
        </NowCard>
      ) : day.phase === 'heading' && cur ? (
        <NowCard kicker="On the way to" title={nameOf(cur.attractionId)} attraction={byId.get(cur.attractionId)} big={`Get there ${whenText(cur.arrive, now) === 'now' ? 'about now' : `about ${fromMinutes(cur.arrive)}`}`}>
          <Text style={styles.cardSub}>
            {stayLine(cur)}
            {cur.closedThen ? ' May be closed by then.' : ''}
          </Text>
          <View style={styles.legBox}>
            <Leg leg={cur.legIn} nb={nb} lookup={transit.lookup} bare />
          </View>
          <ActionRow>
            <ActionButton icon="skip-forward" label="Skip this one" onPress={() => skip([cur.attractionId])} />
          </ActionRow>
        </NowCard>
      ) : day.phase === 'here' && cur ? (
        <NowCard
          kicker="You're at"
          title={nameOf(cur.attractionId)}
          attraction={byId.get(cur.attractionId)}
          big={cur.depart <= now ? 'Time to go' : `Leave at ${fromMinutes(cur.depart)}`}
        >
          <Text style={styles.cardSub}>
            {cur.depart > now ? `${countdownText(cur.depart - now)} left here.` : next ? `Head to ${nameOf(next.attractionId)} when you're ready.` : 'That was the last stop.'}
            {cur.start > now ? ` Opens at ${fromMinutes(cur.start)}.` : ''}
          </Text>
          <ActionRow>
            <ActionButton icon="check" label={next ? 'Done, next stop' : 'Done'} primary onPress={() => done(cur.attractionId)} />
            <ActionButton icon="skip-forward" label="Skip" onPress={() => skip([cur.attractionId])} />
          </ActionRow>
        </NowCard>
      ) : day.phase === 'returning' && plan.returnLeg ? (
        <NowCard kicker="Last leg" title={`Back to ${end?.name ?? 'the end point'}`} big={`Get there about ${fromMinutes(day.projectedEnd)}`}>
          <View style={styles.legBox}>
            <Leg leg={plan.returnLeg} nb={nb} lookup={transit.lookup} bare />
          </View>
        </NowCard>
      ) : (
        <NowCard kicker={`Done · ${clock.now.time}`} title="That's the day">
          <Text style={styles.cardSub}>Nice one. Enjoy the rest of your time in {data.destination.name}.</Text>
          <ActionRow>
            <ActionButton icon="radio" label="Start another live day" onPress={() => router.replace('/go')} />
          </ActionRow>
        </NowCard>
      )}

      {day.severity !== 'ok' || day.suggestSkip.length ? <CatchUp day={day} plan={plan} nameOf={nameOf} onSkip={skip} /> : null}

      {next && (day.phase === 'here' || day.phase === 'heading' || day.phase === 'before-start') ? (
        <View style={styles.nextCard}>
          <Text style={styles.kickerDark}>Next · {fromMinutes(next.arrive)}</Text>
          <StopRow stop={next} a={byId.get(next.attractionId)} nb={nb} />
          {day.phase === 'here' ? (
            <>
              <Text style={styles.howTitle}>How to get there · leave {cur && cur.depart > now ? fromMinutes(cur.depart) : 'now'}</Text>
              <Leg leg={next.legIn} nb={nb} lookup={transit.lookup} bare />
            </>
          ) : (
            <LegLine leg={next.legIn} />
          )}
        </View>
      ) : null}

      {later.length ? (
        <View style={styles.later}>
          <Text style={styles.laterTitle}>Coming up after</Text>
          {later.map((st) => (
            <LaterRow key={st.attractionId} stop={st} a={byId.get(st.attractionId)} onSkip={() => skip([st.attractionId])} />
          ))}
          {end && day.phase !== 'finished' ? (
            <View style={styles.laterRow}>
              <Text style={styles.laterTime}>{fromMinutes(day.projectedEnd)}</Text>
              <Text style={[styles.laterName, { color: colors.muted }]}>Back at {end.name}</Text>
            </View>
          ) : null}
        </View>
      ) : null}

      <View style={styles.footerLinks}>
        <Pressable onPress={() => router.push('/plan')} accessibilityRole="link" style={(state) => [styles.footLink, focusRing(state)]}>
          <Icon name="map" size={18} color={colors.link} />
          <Text style={styles.link}>See the whole day and map</Text>
        </Pressable>
        <Pressable onPress={() => router.navigate('/')} accessibilityRole="link" style={(state) => [styles.footLink, focusRing(state)]}>
          <Icon name="calendar" size={18} color={colors.link} />
          <Text style={styles.link}>Plan a day ahead instead</Text>
        </Pressable>
      </View>
      <Text style={styles.small}>Times are estimates and move with you: tap Done when you leave a place.</Text>
    </Screen>
  );
}

const toStart = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

function stayLine(st: LiveStop): string {
  const stay = st.depart - st.start;
  return `Stay about ${formatDuration(stay)}, until ${fromMinutes(st.depart)}.`;
}

/** LIVE · 10:42 · Lisbon · on time / 15 min behind */
function StatusLine({ day, city, time }: { day: LiveDay; city: string; time: string }) {
  const active = day.phase === 'heading' || day.phase === 'here' || day.phase === 'returning';
  const color = day.severity === 'late' ? colors.nope : day.severity === 'tight' ? colors.warn : colors.like;
  // What matters live is whether the day still fits, not the original timetable (skips rebuild it).
  const status = !active ? '' : day.overMinutes > 0 ? `${day.overMinutes} min over` : 'On track';
  return (
    <View style={styles.statusRow} accessibilityRole="summary">
      <View style={styles.liveBadge}>
        {active ? <Pulse color={colors.glow} /> : <Icon name="radio" size={12} color="#fff" />}
        <Text style={styles.liveBadgeText}>Live</Text>
      </View>
      <Text style={styles.statusText} numberOfLines={1}>
        {time} · {city}
      </Text>
      {status ? <Text style={[styles.statusState, { color }]}>{status}</Text> : null}
    </View>
  );
}

function NowCard(props: { kicker: string; title: string; big?: string; attraction?: Attraction; children?: ReactNode }) {
  const a = props.attraction;
  return (
    <View style={styles.nowCard}>
      <View style={styles.nowHead}>
        {a ? (
          <View style={[styles.nowThumb, { backgroundColor: CATEGORY_STYLE[a.categories[0]].color }]}>
            {a.photoUrl ? (
              <Image source={{ uri: a.photoUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors />
            ) : (
              <PlaceArt id={a.id} category={a.categories[0]} label={false} thumb />
            )}
          </View>
        ) : null}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.kicker}>{props.kicker}</Text>
          <Text style={styles.nowTitle} accessibilityRole="header">
            {props.title}
          </Text>
        </View>
      </View>
      {props.big ? <Text style={styles.big}>{props.big}</Text> : null}
      <View style={styles.nowBody}>{props.children}</View>
    </View>
  );
}

function ActionRow({ children }: { children: ReactNode }) {
  return <View style={styles.actionRow}>{children}</View>;
}

function ActionButton({ icon, label, onPress, primary }: { icon: IconName; label: string; onPress: () => void; primary?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={(state) => [styles.action, primary && styles.actionPrimary, state.pressed && { opacity: 0.8 }, focusRing(state)]}>
      <Icon name={icon} size={18} color={primary ? '#fff' : colors.text} />
      <Text style={[styles.actionText, primary && { color: '#fff' }]}>{label}</Text>
    </Pressable>
  );
}

function StopRow({ stop, a, nb }: { stop: LiveStop; a?: Attraction; nb: (id?: string) => NeighborhoodProperties | undefined }) {
  if (!a) return null;
  const area = nb(a.neighborhoodId);
  const c = area ? cautionStyle(area) : undefined;
  return (
    <View style={styles.stopRow}>
      <View style={[styles.thumb, { backgroundColor: CATEGORY_STYLE[a.categories[0]].color }]}>
        {a.photoUrl ? (
          <Image source={{ uri: a.photoUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors />
        ) : (
          <PlaceArt id={a.id} category={a.categories[0]} label={false} thumb />
        )}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.stopName}>{a.name}</Text>
        <Text style={styles.stopMeta}>
          {fromMinutes(stop.arrive)}–{fromMinutes(stop.depart)}
          {area ? ` · ${area.name}` : ''}
        </Text>
        {stop.closedThen ? <Text style={[styles.stopMeta, { color: colors.dangerText }]}>May be closed by the time you get there</Text> : null}
        {c && (area?.cautionLevel === 'elevated' || area?.cautionLevel === 'high') ? <Text style={[styles.stopMeta, { color: c.fg }]}>{c.label}</Text> : null}
      </View>
    </View>
  );
}

/** One line for a leg: "Walk 12 min", "Bus 15 · 18 min", "Taxi · about 9 min". */
function LegLine({ leg }: { leg: RouteLeg }) {
  const icon: IconName = leg.ride ? VEHICLE_ICON[leg.ride.vehicle] : leg.mode === 'walk' ? 'footprints' : 'car-taxi-front';
  const text = leg.ride
    ? `${segmentHead(leg.ride)} · ${formatDuration(leg.durationMinutes)} door to door`
    : leg.mode === 'walk'
      ? `Walk ${formatDuration(leg.durationMinutes)} · ${(leg.distanceMeters / 1000).toFixed(1)} km`
      : `${leg.provider === 'osrm' ? 'Taxi' : 'Transit or taxi'} · about ${formatDuration(leg.durationMinutes)}`;
  return (
    <View style={styles.legLine}>
      <Icon name={icon} size={16} color={colors.muted} />
      <Text style={styles.stopMeta}>{text}</Text>
    </View>
  );
}

function LaterRow({ stop, a, onSkip }: { stop: LiveStop; a?: Attraction; onSkip: () => void }) {
  if (!a) return null;
  return (
    <View style={styles.laterRow}>
      <Text style={styles.laterTime}>{fromMinutes(stop.arrive)}</Text>
      <View style={{ flex: 1 }}>
        <Text style={styles.laterName} numberOfLines={1}>
          {a.name}
        </Text>
        {stop.closedThen ? (
          <Text style={[styles.laterMeta, { color: colors.dangerText }]}>May be closed by then</Text>
        ) : null}
      </View>
      <Pressable onPress={onSkip} accessibilityRole="button" accessibilityLabel={`Skip ${a.name}`} hitSlop={6} style={(state) => [styles.laterSkip, focusRing(state)]}>
        <Text style={styles.laterSkipText}>Skip</Text>
      </Pressable>
    </View>
  );
}

function CatchUp({ day, plan, nameOf, onSkip }: { day: LiveDay; plan: { settings: { endTime: string; deadline?: { kind: string; at: string; returnPointName: string } } }; nameOf: (id: string) => string; onSkip: (ids: string[]) => void }) {
  const d = plan.settings.deadline;
  const msg =
    day.severity === 'late' && d
      ? `At this pace you'd reach ${d.returnPointName} at ${fromMinutes(day.projectedEnd)}, after your ${d.kind} at ${d.at}.`
      : day.severity === 'tight'
        ? `Your day would now run until ${fromMinutes(day.projectedEnd)}, past ${d ? 'your buffer' : plan.settings.endTime}.`
        : 'A place coming up may be closed by the time you get there.';
  return (
    <Notice tone={day.severity === 'late' ? 'danger' : 'warn'} alert>
      {msg}
      {day.suggestSkip.length ? (
        <Text>
          {'\n'}
          <Text style={styles.catchLink} onPress={() => onSkip(day.suggestSkip)} accessibilityRole="button">
            Skip {joinNames(day.suggestSkip.map(nameOf))} to catch up
          </Text>
        </Text>
      ) : null}
    </Notice>
  );
}

/** A soft breathing dot: the day is live. */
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
      <Animated.View style={[styles.halo, { backgroundColor: color, opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.45, 0] }), transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 2.2] }) }] }]} />
      <View style={[styles.dot, { backgroundColor: color }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  muted: { color: colors.muted, fontSize: 15 },
  small: { color: colors.muted, fontSize: 12, marginTop: space.md },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.xs, marginBottom: space.md },
  liveBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.night, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 },
  liveBadgeText: { color: '#fff', fontWeight: '700', fontSize: 12, letterSpacing: 1, textTransform: 'uppercase' },
  statusText: { color: colors.text, fontSize: 14, fontWeight: '600', flex: 1 },
  statusState: { fontSize: 14, fontWeight: '700' },
  nowCard: { backgroundColor: colors.night, borderRadius: radius.xl, padding: space.lg, ...shadow.card },
  nowHead: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  nowThumb: { width: 64, height: 64, borderRadius: 14, overflow: 'hidden' },
  kicker: { color: 'rgba(255,255,255,0.7)', fontSize: 12, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase' },
  kickerDark: { color: colors.primary, fontSize: 12, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase', marginBottom: space.sm },
  nowTitle: { color: '#fff', fontFamily: fonts.display, fontSize: 26, lineHeight: 31, marginTop: 2 },
  big: { color: colors.sun, fontFamily: fonts.display, fontSize: 34, lineHeight: 40, letterSpacing: -0.6, marginTop: space.md },
  nowBody: { marginTop: space.xs },
  cardSub: { color: 'rgba(255,255,255,0.86)', fontSize: 15, lineHeight: 21, marginTop: space.xs },
  legBox: { backgroundColor: colors.card, borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: space.sm, marginTop: space.md },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.md },
  action: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 46, paddingHorizontal: space.lg, borderRadius: radius.pill, backgroundColor: '#F3ECE2' },
  actionPrimary: { backgroundColor: colors.primary },
  actionText: { color: colors.text, fontWeight: '700', fontSize: 15 },
  nextCard: { backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: space.lg, marginTop: space.lg, ...shadow.card },
  howTitle: { color: colors.text, fontSize: 13, fontWeight: '700', marginTop: space.md, marginBottom: 2 },
  stopRow: { flexDirection: 'row', gap: space.md, alignItems: 'center' },
  thumb: { width: 52, height: 52, borderRadius: 12, overflow: 'hidden' },
  stopName: { color: colors.text, fontFamily: fonts.display, fontSize: 20, lineHeight: 25 },
  stopMeta: { color: colors.muted, fontSize: 13, marginTop: 2 },
  legLine: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: space.md },
  later: { marginTop: space.xl },
  laterTitle: { color: colors.muted, fontSize: 12, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase', marginBottom: space.xs },
  laterRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  laterTime: { color: colors.muted, fontSize: 14, fontWeight: '600', width: 48 },
  laterName: { color: colors.text, fontSize: 15 },
  laterMeta: { color: colors.muted, fontSize: 12, marginTop: 1 },
  laterSkip: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 6 },
  laterSkipText: { color: colors.link, fontSize: 13, fontWeight: '600' },
  catchLink: { color: colors.dangerText, fontWeight: '700', textDecorationLine: 'underline' },
  footerLinks: { marginTop: space.xl, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border, paddingTop: space.sm },
  footLink: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  link: { color: colors.link, fontSize: 15, fontWeight: '600' },
  pulseBox: { width: 10, height: 10, alignItems: 'center', justifyContent: 'center' },
  halo: { position: 'absolute', width: 10, height: 10, borderRadius: 5 },
  dot: { width: 10, height: 10, borderRadius: 5 },
});
