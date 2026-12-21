/**
 * Steps 2 and 3 of planning, one page each. "When" (/start?city=<id>): the day (a strip of real
 * dates) and the hours as one bar across the day. "Where" (/where?city=&date=&start=&end=): where
 * you start, with pace, budget, getting around, ending back at the start and a hard deadline
 * under "More options" with sensible defaults. Avoiding flagged areas is always on.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Switch, View } from 'react-native';
import { Text } from '../components/Text';

import { AdvisoryNote } from '../components/AdvisoryNote';
import { customPoint, CUSTOM_RETURN_ID, CUSTOM_START_ID } from '../core/address';
import type { NeighborhoodFeature, PresetPoint } from '../core/types';
import { Chip } from '../components/Chip';
import { Field, Row } from '../components/Field';
import { PrimaryButton } from '../components/PrimaryButton';
import { SampleDataBanner } from '../components/SampleDataBanner';
import { Segmented } from '../components/Segmented';
import { Stepper } from '../components/Stepper';
import { Icon } from '../components/Icon';
import { colors, fonts, radius, shadow, space, SWITCH_COLORS } from '../components/theme';
import { AddressSearch } from '../components/AddressSearch';
import { Button, Centered, Notice, Screen, focusRing } from '../components/ui';
import { likedIds } from '../core/scoring';
import { addDays, formatDuration, fromMinutes, nowInZone, roundUpTo, toMinutes, windowMinutes } from '../core/time';
import {
  DEFAULT_DEADLINE_BUFFER_MINUTES,
  type BudgetLevel,
  type Destination,
  type HardDeadline,
  type TransportMode,
  type TripSettings,
  type WalkingAbility,
} from '../core/types';
import { destinationCatalog, loadNeighborhoods, subscribeLiveUpdates } from '../data/sources';
import { describeStartPlace, START_KIND, startMapData, startPlaceLine } from '../core/startPlaces';
import type { IconName } from '../components/Icon';
import { RouteMap } from '../components/RouteMap';
import { config } from '../services/config';
import { tripKey } from '../services/storage';
import { useTrip } from '../state/TripContext';
import { DayBar, DayStrip, dayLabel } from '../components/DayPicker';
import { StepProgress } from '../components/StepProgress';
import { TimeValue } from '../components/TimeValue';
import { sunriseMinutesAt, sunsetMinutesAt } from '../core/sun';

const DEADLINE_KINDS: { value: HardDeadline['kind']; label: string }[] = [
  { value: 'flight', label: 'Flight' },
  { value: 'ship', label: 'Ship' },
  { value: 'train', label: 'Train' },
  { value: 'meeting', label: 'Meeting' },
  { value: 'other', label: 'Other' },
];

/** One setting for how hard the day should be: walking distance and breathing room between stops (see SCHEDULER.breatherMinutes). */
const PACE_HINT: Record<WalkingAbility, string> = {
  easy: 'Short walks and 20 minutes to breathe after each stop.',
  moderate: 'Normal walks and 10 minutes to spare after each stop.',
  lots: 'Long walks and back-to-back stops. Fits the most in.',
};

const PACE_LABEL: Record<WalkingAbility, string> = { easy: 'Relaxed', moderate: 'Balanced', lots: 'Packed' };
const BUDGET_LABEL: Record<BudgetLevel, string> = { low: '$ budget', medium: '$$ budget', high: '$$$ budget' };

/** "sunset 17:24, 35 min before you finish" / "sunset 17:24, after you finish". */
function sunsetLine(sunset: number, finish: number): string {
  const at = `sunset ${fromMinutes(sunset)}`;
  if (sunset >= finish) return `${at}, after you finish`;
  return `${at}, ${formatDuration(finish - sunset)} before you finish`;
}

const LAST_START = 22 * 60 + 45; // leaves room for a one-hour window ending 23:45
const LAST_END = 23 * 60 + 45;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function TripSetup({ part }: { part: 'when' | 'where' }) {
  const trip = useTrip();
  const [destinations, setDestinations] = useState<Destination[]>([]);
  const params = useLocalSearchParams<{ city?: string; date?: string; start?: string; end?: string }>();
  // The city picked in step 1; coming back to this step without one uses your current trip's.
  const destId = params.city ?? trip.settings?.destinationId;
  const [startPointId, setStartPointId] = useState<string>();
  // Addresses the user searched for; shown as extra chips next to the preset places.
  const [customStart, setCustomStart] = useState<PresetPoint>();
  const [customReturn, setCustomReturn] = useState<PresetPoint>();
  const [day, setDay] = useState<string>();
  const [startTime, setStartTime] = useState('10:00');
  const [endTime, setEndTime] = useState('14:00');
  const [useDeadline, setUseDeadline] = useState(false);
  const [deadlineKind, setDeadlineKind] = useState<HardDeadline['kind']>('flight');
  const [returnPointId, setReturnPointId] = useState<string>();
  const [deadlineAt, setDeadlineAt] = useState('17:00');
  const [buffer, setBuffer] = useState(DEFAULT_DEADLINE_BUFFER_MINUTES);
  const [walking, setWalking] = useState<WalkingAbility>('moderate');
  const [budget, setBudget] = useState<BudgetLevel>('medium');
  const [transport, setTransport] = useState<TransportMode>('walk+transit');
  const [roundTrip, setRoundTrip] = useState(true);
  const [moreOpen, setMoreOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<string>();
  const [confirmClear, setConfirmClear] = useState(false);
  const restored = useRef(false);
  useEffect(() => {
    let alive = true;
    const refresh = () => destinationCatalog.listDestinations().then((l) => alive && setDestinations(l));
    refresh();
    // A city finished loading its airports, restaurants or neighborhoods in the background.
    const off = subscribeLiveUpdates(refresh);
    return () => {
      alive = false;
      off();
    };
  }, []);

  // Pre-fill preferences (pace, budget, getting around) from the last saved trip, once.
  useEffect(() => {
    const s = trip.settings;
    if (!trip.ready || !s) return;
    // No city is preselected: you always pick where you are. Your last day stays one tap away
    // under "Continue your day", and its times come back if you pick the same city again.
    setWalking(s.walking);
    setBudget(s.budget);
    setTransport(s.transport);
    setRoundTrip(s.roundTrip !== false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip.ready]);

  const destination = destinations.find((d) => d.id === destId);
  // Neighborhoods, so each start place can say which one it's in and the map can shade them.
  const [areas, setAreas] = useState<NeighborhoodFeature[]>([]);
  const areasKey = destination ? `${destination.id}:${destination.presetPoints.length}` : '';
  useEffect(() => {
    setAreas([]);
    if (!destination) return;
    let alive = true;
    loadNeighborhoods(destination).then((f) => alive && setAreas(f));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [areasKey]);
  const local = useMemo(() => (destination ? nowInZone(destination.timeZone) : undefined), [destination?.id]);
  const nowMinutes = local ? toMinutes(local.time) : 0;
  const date = day ?? local?.date ?? '';
  const isToday = !!local && date === local.date;
  // Today: the start can't be earlier than the current quarter hour.
  const earliestStart = isToday ? Math.min(Math.floor(nowMinutes / 15) * 15, LAST_START) : 0;

  // On the Where page, the day and hours picked on the When page win.
  const applyChosenTimes = () => {
    if (part !== 'where' || !params.date || !params.start || !params.end) return;
    setDay(params.date);
    setStartTime(params.start);
    setEndTime(params.end);
    if (toMinutes(deadlineAt) < toMinutes(params.start) + 60) setDeadlineAt(fromMinutes(Math.min(toMinutes(params.start) + 6 * 60, LAST_END)));
  };

  // When the city changes, default start point and times to "now" there (or to the saved trip's, once).
  useEffect(() => {
    if (!destination || !local) return;
    const center = destination.presetPoints.find((p) => p.kind === 'city-center') ?? destination.presetPoints[0];
    const saved = trip.settings;
    if (saved && saved.destinationId === destination.id && !restored.current) {
      restored.current = true;
      if (saved.date >= local.date) {
        const byName = (name?: string) => destination.presetPoints.find((p) => p.name === name) ?? center;
        const wasPreset = destination.presetPoints.some((p) => p.name === saved.startPointName);
        // The start is never chosen for you; a searched address from last time comes back as a chip to tap.
        setStartPointId(undefined);
        if (!wasPreset) setCustomStart(customPoint(CUSTOM_START_ID, { name: saved.startPointName, location: saved.startPoint }));
        setDay(saved.date);
        setStartTime(saved.startTime);
        setEndTime(saved.endTime);
        const d = saved.deadline;
        setUseDeadline(!!d);
        if (d) setMoreOpen(true);
        if (d) {
          setDeadlineKind(d.kind);
          setReturnPointId(byName(d.returnPointName)?.id);
          setDeadlineAt(d.at);
          setBuffer(d.bufferMinutes);
        } else {
          setReturnPointId(center?.id);
          setDeadlineAt(fromMinutes(Math.min(toMinutes(saved.startTime) + 6 * 60, LAST_END)));
        }
        applyChosenTimes();
        return;
      }
    }
    setCustomStart(undefined);
    setCustomReturn(undefined);
    setStartPointId(undefined); // you choose where you start: a preset place or your own address
    setReturnPointId(center?.id);
    // Default to "now" there; in the middle of the night, suggest 09:00 instead
    // (today if it's early morning, tomorrow if it's late evening).
    const nowMin = toMinutes(local.time);
    const tooLate = nowMin > 20 * 60;
    const tooEarly = nowMin < 7 * 60;
    const start = tooLate || tooEarly ? 9 * 60 : roundUpTo(nowMin, 15);
    setStartTime(fromMinutes(start));
    setEndTime(fromMinutes(Math.min(start + 4 * 60, LAST_END)));
    setDeadlineAt(fromMinutes(Math.min(start + 6 * 60, LAST_END)));
    setDay(tooLate ? addDays(local.date, 1) : local.date);
    applyChosenTimes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [destination?.id]);

  const startChoices = destination ? [...destination.presetPoints, ...(customStart ? [customStart] : [])] : [];
  const returnChoices = destination ? [...destination.presetPoints, ...(customReturn ? [customReturn] : [])] : [];
  const startPoint = startChoices.find((p) => p.id === startPointId);
  const isCustom = (p: PresetPoint) => p.id === CUSTOM_START_ID || p.id === CUSTOM_RETURN_ID;
  const startMap = useMemo(
    () => (destination ? startMapData(startChoices, startPointId, destination, areas, isCustom) : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [destination, customStart, startPointId, areas],
  );
  const startInfo = startPoint && destination ? describeStartPlace(startPoint, destination, areas, isCustom(startPoint)) : undefined;
  const returnPoint = returnChoices.find((p) => p.id === returnPointId);
  const deadline: HardDeadline | undefined =
    useDeadline && returnPoint
      ? {
          kind: deadlineKind,
          returnPoint: returnPoint.location,
          returnPointName: returnPoint.name,
          at: deadlineAt,
          bufferMinutes: buffer,
        }
      : undefined;
  const available = windowMinutes({ startTime, endTime, deadline });
  const valid = !!destination && !!startPoint && available >= 60;

  // Times stay inside the day: no wrapping past midnight, end after start, deadline after the buffer.
  // You can pick any exact minute; − and + step to the previous or next quarter hour.
  const setStart = (minutes: number) => {
    const next = clamp(minutes, earliestStart, LAST_START);
    setStartTime(fromMinutes(next));
    if (toMinutes(endTime) < next + 60) setEndTime(fromMinutes(Math.min(next + 60, LAST_END)));
    if (toMinutes(deadlineAt) < next + 60 + buffer) setDeadlineAt(fromMinutes(Math.min(next + 60 + buffer, LAST_END)));
  };
  const setEnd = (minutes: number) => setEndTime(fromMinutes(clamp(minutes, toMinutes(startTime) + 60, LAST_END)));
  const setDeadline = (minutes: number) =>
    setDeadlineAt(fromMinutes(clamp(minutes, Math.min(toMinutes(startTime) + 60 + buffer, LAST_END), LAST_END)));
  const quarter = (hhmm: string, dir: 1 | -1) => {
    const m = toMinutes(hhmm);
    return dir > 0 ? Math.floor(m / 15) * 15 + 15 : Math.ceil(m / 15) * 15 - 15;
  };
  const moveDeadline = (dir: 1 | -1) => setDeadline(quarter(deadlineAt, dir));
  const chooseDay = (next: string) => {
    setDay(next);
    if (local && next === local.date && toMinutes(startTime) < Math.min(Math.floor(nowMinutes / 15) * 15, LAST_START)) {
      const next = Math.min(Math.floor(nowMinutes / 15) * 15, LAST_START);
      setStartTime(fromMinutes(next));
      if (toMinutes(endTime) < next + 60) setEndTime(fromMinutes(Math.min(next + 60, LAST_END)));
      if (toMinutes(deadlineAt) < next + 60 + buffer) setDeadlineAt(fromMinutes(Math.min(next + 60 + buffer, LAST_END)));
    }
  };

  const sameTrip = !!(trip.settings && destination && tripKey(trip.settings) === tripKey({ destinationId: destination.id, date, startTime }));
  const likes = likedIds(trip.profile).length;
  const wouldClear = !!trip.settings && !sameTrip && (likes > 0 || trip.doneIds.length > 0 || trip.pinnedIds.length > 0 || trip.removedIds.length > 0);
  useEffect(() => setConfirmClear(false), [destId, date, startTime]);

  const submit = async () => {
    if (!destination || !startPoint || !local) return;
    if (wouldClear && !confirmClear) {
      setConfirmClear(true);
      return;
    }
    setBusy(true);
    setLoadError(undefined);
    const settings: TripSettings = {
      destinationId: destination.id,
      startPoint: startPoint.location,
      startPointName: startPoint.name,
      date,
      startTime,
      endTime,
      deadline,
      groupSize: trip.settings?.groupSize ?? 1,
      walking,
      budget,
      transport,
      // Always on: routes and picks skip neighborhoods official sources flag to avoid.
      avoidFlaggedAreas: true,
      roundTrip,
      interests: trip.settings?.destinationId === destination.id ? trip.settings.interests : [],
    };
    try {
      await trip.startTrip(settings);
      router.push(sameTrip && likes > 0 ? '/swipe' : '/taste');
    } catch (e) {
      setLoadError(`Couldn't load ${destination.name}: ${(e as Error).message || 'unknown error'}. Check your connection and try again.`);
    } finally {
      setBusy(false);
    }
  };

  if (!trip.ready) {
    return (
      <Centered>
        <ActivityIndicator />
      </Centered>
    );
  }

  const footer = destination ? (
    <>
      {loadError ? (
        <Notice tone="danger" alert style={styles.footerNotice}>
          {loadError}
        </Notice>
      ) : null}
      {confirmClear ? (
        <Notice tone="warn" alert style={styles.footerNotice}>
          Starting a different day clears your {likes} liked place{likes === 1 ? '' : 's'} and any edits. Tap again to continue.
        </Notice>
      ) : null}
      {part === 'when' ? (
        <PrimaryButton
          title="Next: where you start"
          icon="arrow-right"
          onPress={() => router.push({ pathname: '/where', params: { city: destination.id, date, start: startTime, end: endTime } })}
          disabled={available < 60}
        />
      ) : (
        <PrimaryButton
          title={busy ? 'Loading…' : !startPoint ? 'Choose a starting point' : confirmClear ? 'Yes, start over' : loadError ? 'Try again' : 'Next: your interests'}
          onPress={submit}
          disabled={!valid || busy}
        />
      )}
    </>
  ) : undefined;

  if (!destination || !local) {
    return (
      <Centered>
        {destId && destinations.length && !destination ? (
          <>
            <Text style={[styles.placeWhere, { textAlign: 'center', marginBottom: space.lg }]}>Pick a city first.</Text>
            <Button title="Choose a city" onPress={() => router.navigate('/')} />
          </>
        ) : destId ? (
          <ActivityIndicator />
        ) : (
          <>
            <Text style={[styles.placeWhere, { textAlign: 'center', marginBottom: space.lg }]}>Pick a city first.</Text>
            <Button title="Choose a city" onPress={() => router.navigate('/')} />
          </>
        )}
      </Centered>
    );
  }

  const sunrise = sunriseMinutesAt(date, destination.center.lat, destination.center.lng, destination.timeZone);
  const sunset = sunsetMinutesAt(date, destination.center.lat, destination.center.lng, destination.timeZone);
  const finish = deadline ? toMinutes(deadlineAt) - buffer : toMinutes(endTime);

  const cityLine = `${destination.name}${destination.country ? `, ${destination.country}` : ''}`;

  if (part === 'where') {
    return (
      <Screen footer={footer}>
        <StepProgress step={3} />
        <Text style={styles.kicker}>{cityLine}</Text>
        <Text style={styles.headline} accessibilityRole="header">
          Where do you <Text style={styles.headlineAccent}>start?</Text>
        </Text>
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.navigate({ pathname: '/start', params: { city: destination.id } }))}
          accessibilityRole="button"
          accessibilityLabel={`${dayLabel(date, local.date)}, ${startTime} to ${fromMinutes(finish)}. Change the day or time`}
          style={(state) => [styles.whenChip, focusRing(state)]}
        >
          <Icon name="calendar-days" size={18} color={colors.primary} />
          <View style={{ flex: 1 }}>
            <Text style={styles.whenText}>
              {dayLabel(date, local.date)} · {startTime} to {fromMinutes(finish)}
            </Text>
          </View>
          <Text style={styles.whenChange}>Change</Text>
        </Pressable>
        <>
          <Field label="Starting from" hint={startPoint ? undefined : 'Pick a place below or tap a pin on the map, or search for your own address.'}>
            <Row>
              {startChoices.map((p) => (
                <Chip
                  key={p.id}
                  label={p.name}
                  icon={p.id === CUSTOM_START_ID ? 'map-pin' : (START_KIND[p.kind].icon as IconName)}
                  selected={p.id === startPointId}
                  onPress={() => setStartPointId(p.id)}
                />
              ))}
            </Row>
            {startInfo && startPoint ? (
              <View style={styles.placeInfo} accessibilityLiveRegion="polite">
                <Icon name={isCustom(startPoint) ? 'map-pin' : (START_KIND[startPoint.kind].icon as IconName)} size={18} color={colors.primary} style={{ marginTop: 2, marginRight: space.sm }} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.placeKind}>
                    {startInfo.kind}
                    {startInfo.area ? ` in ${startInfo.area}` : ''}
                  </Text>
                  <Text style={styles.placeWhere}>{startInfo.where}.</Text>
                </View>
              </View>
            ) : null}
            {startMap ? (
              <View style={{ marginTop: space.sm }}>
                <RouteMap
                  data={startMap}
                  source={{ styleUrl: config.mapStyleUrl, tileUrl: config.mapTileUrl }}
                  height={260}
                  title="Map of start places"
                  onPick={(id) => setStartPointId(id)}
                />
              </View>
            ) : null}
            <AddressSearch
              bbox={destination.bbox}
              cityName={destination.name}
              label="Or start from your own address"
              onPick={(a) => {
                setCustomStart(customPoint(CUSTOM_START_ID, a));
                setStartPointId(CUSTOM_START_ID);
              }}
            />
          </Field>


          <Pressable
            onPress={() => setMoreOpen((v) => !v)}
            accessibilityRole="button"
            accessibilityState={{ expanded: moreOpen }}
            accessibilityLabel="More options"
            style={(state) => [styles.moreToggle, focusRing(state)]}
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.moreTitle}>More options</Text>
              <Text style={styles.moreSummary} numberOfLines={2}>
                {[
                  PACE_LABEL[walking],
                  BUDGET_LABEL[budget],
                  transport === 'walk' ? 'Walking only' : 'Walk + transit/taxi',
                  useDeadline ? `${deadlineKind === 'other' ? 'Deadline' : DEADLINE_KINDS.find((k) => k.value === deadlineKind)?.label} at ${deadlineAt}` : roundTrip ? 'End back at start' : 'End anywhere',
                ].join(' · ')}
              </Text>
            </View>
            <Icon name={moreOpen ? 'chevron-up' : 'chevron-down'} size={20} color={colors.muted} />
          </Pressable>

          {moreOpen ? (
            <View style={styles.moreBox}>
              <Field label="Pace" hint={PACE_HINT[walking]}>
                <Segmented
                  value={walking}
                  onChange={setWalking}
                  options={(['easy', 'moderate', 'lots'] as const).map((v) => ({ value: v, label: PACE_LABEL[v] }))}
                />
              </Field>

              <Field label="Budget">
                <Segmented
                  value={budget}
                  onChange={setBudget}
                  options={[
                    { value: 'low', label: '$ Low' },
                    { value: 'medium', label: '$$ Medium' },
                    { value: 'high', label: '$$$ High' },
                  ]}
                />
              </Field>

              <Field label="Getting around">
                <Segmented
                  value={transport}
                  onChange={setTransport}
                  options={[
                    { value: 'walk', label: 'Walking only' },
                    { value: 'walk+transit', label: 'Walk + transit/taxi' },
                  ]}
                />
              </Field>

              {!useDeadline ? (
                <View style={[styles.switchRow, { marginBottom: space.lg }]}>
                  <Text style={[styles.switchLabel, { flex: 1, paddingRight: space.md }]}>End the day back where I started</Text>
                  <Switch {...SWITCH_COLORS} value={roundTrip} onValueChange={setRoundTrip} accessibilityLabel="End the day back at the start" />
                </View>
              ) : null}

              <Field label="Something you can't miss?" hint="A flight, ship, train or meeting. Your day will end back there in time.">
                <View style={styles.switchRow}>
                  <Text style={styles.switchLabel}>Hard deadline</Text>
                  <Switch {...SWITCH_COLORS} value={useDeadline} onValueChange={setUseDeadline} accessibilityLabel="Hard deadline" />
                </View>
                {useDeadline ? (
                  <View style={styles.deadlineBox}>
                    <Row>
                      {DEADLINE_KINDS.map((k) => (
                        <Chip key={k.value} label={k.label} selected={k.value === deadlineKind} onPress={() => setDeadlineKind(k.value)} />
                      ))}
                    </Row>
                    <Text style={styles.subLabel}>Be back at</Text>
                    <Row>
                      {returnChoices.map((p) => (
                        <Chip
                          key={p.id}
                          label={p.name}
                          icon={p.id === CUSTOM_RETURN_ID ? 'map-pin' : (START_KIND[p.kind].icon as IconName)}
                          selected={p.id === returnPointId}
                          onPress={() => setReturnPointId(p.id)}
                        />
                      ))}
                    </Row>
                    {returnPoint && destination ? (
                      <Text style={styles.placeWhere}>{startPlaceLine(describeStartPlace(returnPoint, destination, areas, isCustom(returnPoint)))}.</Text>
                    ) : null}
                    <AddressSearch
                      bbox={destination.bbox}
                      cityName={destination.name}
                      label="Or be back at your own address"
                      onPick={(a) => {
                        setCustomReturn(customPoint(CUSTOM_RETURN_ID, a));
                        setReturnPointId(CUSTOM_RETURN_ID);
                      }}
                    />
                    <View style={styles.timeRow}>
                      <Text style={styles.timeLabel}>By</Text>
                      <Stepper
                        label="deadline"
                        value={deadlineAt}
                        onMinus={() => moveDeadline(-1)}
                        onPlus={() => moveDeadline(1)}
                        onPick={setDeadline}
                        min={fromMinutes(Math.min(toMinutes(startTime) + 60 + buffer, LAST_END))}
                        max={fromMinutes(LAST_END)}
                        minusDisabled={toMinutes(deadlineAt) <= toMinutes(startTime) + 60 + buffer}
                        plusDisabled={toMinutes(deadlineAt) >= LAST_END}
                      />
                    </View>
                    <View style={styles.timeRow}>
                      <Text style={styles.timeLabel}>Buffer</Text>
                      <Stepper
                        label="buffer"
                        value={formatDuration(buffer)}
                        onMinus={() => setBuffer(Math.max(0, buffer - 15))}
                        onPlus={() => setBuffer(Math.min(240, buffer + 15))}
                        minusDisabled={buffer <= 0}
                        plusDisabled={buffer >= 240}
                      />
                    </View>
                  </View>
                ) : null}
              </Field>
            </View>
          ) : null}

          <AdvisoryNote country={destination.country} />
        </>
      </Screen>
    );
  }

  return (
    <Screen footer={footer}>
      <StepProgress step={2} />
      <Text style={styles.kicker}>{cityLine}</Text>
      <Text style={styles.headline} accessibilityRole="header">
        When are you <Text style={styles.headlineAccent}>going out?</Text>
      </Text>
      <SampleDataBanner live={destination.origin === 'osm'} />

      <View style={{ marginBottom: space.lg }}>
        <DayStrip today={local.date} value={date} onChange={chooseDay} />
      </View>

      <View style={{ marginBottom: space.xl }}>
        <View style={styles.timesHead}>
          <Text style={styles.sectionLabel}>{useDeadline ? 'Time · drag the start' : 'Time · drag the ends'}</Text>
          <Text style={styles.timesHint}>Local time in {destination.name}</Text>
        </View>
        <View style={styles.exactRow}>
          <View style={styles.exact}>
            <Text style={styles.exactLabel}>Start</Text>
            <TimeValue label="start time" value={startTime} onPick={setStart} min={fromMinutes(earliestStart)} max={fromMinutes(LAST_START)} />
          </View>
          <View style={[styles.exact, { alignItems: 'flex-end' }]}>
            <Text style={styles.exactLabel}>{useDeadline ? 'Back by' : 'Until'}</Text>
            {useDeadline ? (
              <Text style={styles.lockedTime}>{fromMinutes(finish)}</Text>
            ) : (
              <TimeValue label="end time" value={endTime} onPick={setEnd} min={fromMinutes(toMinutes(startTime) + 60)} max={fromMinutes(LAST_END)} />
            )}
          </View>
        </View>
        <DayBar
          start={toMinutes(startTime)}
          end={finish}
          onChange={(s, e) => {
            if (s !== toMinutes(startTime)) setStart(s);
            if (!useDeadline && e !== toMinutes(endTime)) setEnd(e);
          }}
          earliest={earliestStart}
          lastStart={LAST_START}
          lastEnd={LAST_END}
          minGap={60}
          sunrise={sunrise}
          sunset={sunset}
          now={isToday ? nowMinutes : undefined}
          endLocked={useDeadline}
        />
        <View style={styles.summary} accessibilityLiveRegion="polite">
          <Text style={styles.summaryTitle}>
            {dayLabel(date, local.date)} · {startTime} to {fromMinutes(finish)}
          </Text>
          <Text style={[styles.summarySub, available < 60 && styles.availableBad]}>
            {available >= 60
              ? [
                  `${formatDuration(available)} for sightseeing`,
                  sunset !== undefined ? sunsetLine(sunset, finish) : undefined,
                  useDeadline ? 'ends with your deadline (next step, More options)' : undefined,
                ]
                  .filter(Boolean)
                  .join(' · ')
              : 'That leaves less than an hour. Drag the ends further apart.'}
          </Text>
        </View>
      </View>

    </Screen>
  );
}

const styles = StyleSheet.create({
  heroMark: { position: 'absolute', left: space.lg },
  kicker: { color: colors.primary, fontSize: 12, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase' },
  headline: { fontFamily: fonts.display, fontSize: 30, lineHeight: 34, letterSpacing: -0.8, color: colors.text, marginTop: 4, marginBottom: space.lg },
  sectionLabel: { fontSize: 12, fontFamily: fonts.bold, color: colors.muted, letterSpacing: 0.6, textTransform: 'uppercase' },
  timesHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: space.sm },
  timesHint: { fontSize: 12, color: colors.muted },
  exactRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: space.sm },
  exact: { flex: 1 },
  exactLabel: { fontSize: 12, color: colors.muted, marginBottom: 2, marginHorizontal: space.xs },
  lockedTime: { fontSize: 18, fontWeight: '600', color: colors.muted, minHeight: 44, textAlignVertical: 'center', lineHeight: 44, marginHorizontal: space.xs },
  summary: { marginTop: space.sm, backgroundColor: colors.surface, borderRadius: radius.md, padding: space.md },
  whenChip: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: colors.surface, marginBottom: space.lg, minHeight: 48 },
  whenText: { fontSize: 15, fontWeight: '600', color: colors.text },
  whenChange: { fontSize: 14, fontWeight: '700', color: colors.primary },
  summaryTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
  summarySub: { fontSize: 13, color: colors.muted, marginTop: 2 },
  headlineAccent: { fontFamily: fonts.displayItalic, color: colors.primary },
  resume: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.accent, borderRadius: radius.lg, padding: space.lg, marginBottom: space.xl, ...shadow.card },
  resumeIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center', marginRight: space.md },
  resumeKicker: { color: '#CFE3E8', fontSize: 11, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', marginBottom: 2 },
  resumeTitle: { color: '#FFFFFF', fontSize: 20, fontFamily: fonts.display },
  resumeSub: { color: '#E3EEF0', fontSize: 13, marginTop: 2 },
  live: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.night, borderRadius: radius.lg, padding: space.lg, ...shadow.card },
  liveIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.glow, alignItems: 'center', justifyContent: 'center', marginRight: space.md },
  liveKicker: { color: colors.glow, fontSize: 11, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', marginBottom: 2 },
  liveTitle: { color: '#FFFFFF', fontSize: 20, fontFamily: fonts.display },
  liveSub: { color: 'rgba(255,255,255,0.78)', fontSize: 13, marginTop: 2, lineHeight: 18 },
  orText: { color: colors.muted, fontSize: 12, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', marginTop: space.xl, marginBottom: space.sm },
  cityRow: { flexDirection: 'row', alignItems: 'center', padding: space.md, borderRadius: radius.md, backgroundColor: colors.selectedBg },
  cityName: { fontSize: 20, fontFamily: fonts.display, color: colors.text },
  citySummary: { marginTop: 3, color: colors.muted, fontSize: 13 },
  timeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 },
  timeLabel: { fontSize: 15, color: colors.text, width: 70 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  switchLabel: { fontSize: 15, color: colors.text },
  deadlineBox: { marginTop: 12, padding: 12, borderRadius: 12, backgroundColor: colors.surface },
  subLabel: { fontSize: 13, fontWeight: '600', color: colors.muted, marginTop: 6, marginBottom: 6 },
  available: { marginTop: space.md, color: colors.primary, fontWeight: '600', fontSize: 15 },
  availableBad: { color: colors.dangerText },
  moreToggle: { flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingVertical: space.md, paddingHorizontal: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, marginBottom: space.lg },
  moreTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
  moreSummary: { fontSize: 13, color: colors.muted, marginTop: 2 },
  moreBox: { marginBottom: space.md },
  placeInfo: { flexDirection: 'row', marginTop: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: colors.selectedBg },
  placeKind: { fontSize: 15, fontWeight: '700', color: colors.text },
  placeWhere: { fontSize: 14, color: colors.muted, marginTop: 2 },
  footerNotice: { marginTop: 0, marginBottom: space.sm },
  footer: { marginTop: space.xxl, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  footerLabel: { fontSize: 12, color: colors.muted, textTransform: 'uppercase', letterSpacing: 0.5 },
  link: { color: colors.link, fontSize: 14, fontWeight: '600', textDecorationLine: 'underline' },
});
