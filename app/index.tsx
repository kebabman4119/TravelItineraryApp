/**
 * Step 1: trip setup. Only three questions up front (city, where you start, until when);
 * pace, budget, getting around, ending back at the start and a hard deadline sit under
 * "More options" with sensible defaults. Avoiding flagged areas is always on.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Switch, View } from 'react-native';
import { Text } from '../src/components/Text';

import { AdvisoryNote } from '../src/components/AdvisoryNote';
import { customPoint, CUSTOM_RETURN_ID, CUSTOM_START_ID } from '../src/core/address';
import type { NeighborhoodFeature, PresetPoint } from '../src/core/types';
import { Chip } from '../src/components/Chip';
import { CityPicker } from '../src/components/CityPicker';
import { Field, Row } from '../src/components/Field';
import { GoogleMeterChip } from '../src/components/GoogleMeter';
import { PrimaryButton } from '../src/components/PrimaryButton';
import { SampleDataBanner } from '../src/components/SampleDataBanner';
import { Segmented } from '../src/components/Segmented';
import { Stepper } from '../src/components/Stepper';
import { Icon } from '../src/components/Icon';
import { colors, fonts, radius, shadow, space, SWITCH_COLORS } from '../src/components/theme';
import { AddressSearch } from '../src/components/AddressSearch';
import { Button, Centered, Notice, Screen, focusRing } from '../src/components/ui';
import { likedIds } from '../src/core/scoring';
import { addDays, formatDuration, fromMinutes, nowInZone, roundUpTo, toMinutes, windowMinutes } from '../src/core/time';
import {
  DEFAULT_DEADLINE_BUFFER_MINUTES,
  type BudgetLevel,
  type Destination,
  type HardDeadline,
  type TransportMode,
  type TripSettings,
  type WalkingAbility,
} from '../src/core/types';
import { destinationCatalog, loadNeighborhoods, subscribeLiveUpdates } from '../src/data/sources';
import { describeStartPlace, START_KIND, startMapData, startPlaceLine } from '../src/core/startPlaces';
import type { IconName } from '../src/components/Icon';
import { RouteMap } from '../src/components/RouteMap';
import { config } from '../src/services/config';
import { tripKey } from '../src/services/storage';
import { useTrip } from '../src/state/TripContext';
import { cityOfTheDay, cityPhoto } from '../src/data/cityPhotos';
import { FloatingBar, PhotoHero, useInsets } from '../src/components/Hero';
import { Wordmark } from '../src/components/Logo';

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

/** "Saturday morning", from a local HH:MM (and today's weekday). */
function partOfDay(time: string): string {
  const h = Number(time.slice(0, 2));
  const part = h < 5 ? 'Late night' : h < 12 ? 'Morning' : h < 17 ? 'Afternoon' : h < 21 ? 'Evening' : 'Night';
  return part;
}

const LAST_START = 22 * 60 + 45; // leaves room for a one-hour window ending 23:45
const LAST_END = 23 * 60 + 45;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export default function Setup() {
  const trip = useTrip();
  const insets = useInsets();
  const [destinations, setDestinations] = useState<Destination[]>([]);
  const [destId, setDestId] = useState<string>();
  const [pickerOpen, setPickerOpen] = useState(true);
  const [startPointId, setStartPointId] = useState<string>();
  // Addresses the user searched for; shown as extra chips next to the preset places.
  const [customStart, setCustomStart] = useState<PresetPoint>();
  const [customReturn, setCustomReturn] = useState<PresetPoint>();
  const [dayOffset, setDayOffset] = useState(0);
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
  // "New search" in the header sends a fresh value here: clear the city and open the search again.
  const { newSearch } = useLocalSearchParams<{ newSearch?: string }>();
  useEffect(() => {
    if (!newSearch) return;
    setDestId(undefined);
    setPickerOpen(true);
  }, [newSearch]);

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
  // Today: the start can't be earlier than the current quarter hour.
  const earliestStart = dayOffset === 0 ? Math.min(Math.floor(nowMinutes / 15) * 15, LAST_START) : 0;

  // When the city changes, default start point and times to "now" there (or to the saved trip's, once).
  useEffect(() => {
    if (!destination || !local) return;
    const center = destination.presetPoints.find((p) => p.kind === 'city-center') ?? destination.presetPoints[0];
    const saved = trip.settings;
    if (saved && saved.destinationId === destination.id && !restored.current) {
      restored.current = true;
      const diff = saved.date === local.date ? 0 : saved.date === addDays(local.date, 1) ? 1 : -1;
      if (diff >= 0) {
        const byName = (name?: string) => destination.presetPoints.find((p) => p.name === name) ?? center;
        const wasPreset = destination.presetPoints.some((p) => p.name === saved.startPointName);
        // The start is never chosen for you; a searched address from last time comes back as a chip to tap.
        setStartPointId(undefined);
        if (!wasPreset) setCustomStart(customPoint(CUSTOM_START_ID, { name: saved.startPointName, location: saved.startPoint }));
        setDayOffset(diff);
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
    setDayOffset(tooLate ? 1 : 0);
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
  const moveStart = (dir: 1 | -1) => setStart(quarter(startTime, dir));
  const moveEnd = (dir: 1 | -1) => setEnd(quarter(endTime, dir));
  const moveDeadline = (dir: 1 | -1) => setDeadline(quarter(deadlineAt, dir));
  const chooseDay = (offset: number) => {
    setDayOffset(offset);
    if (offset === 0 && toMinutes(startTime) < Math.min(Math.floor(nowMinutes / 15) * 15, LAST_START)) {
      const next = Math.min(Math.floor(nowMinutes / 15) * 15, LAST_START);
      setStartTime(fromMinutes(next));
      if (toMinutes(endTime) < next + 60) setEndTime(fromMinutes(Math.min(next + 60, LAST_END)));
      if (toMinutes(deadlineAt) < next + 60 + buffer) setDeadlineAt(fromMinutes(Math.min(next + 60 + buffer, LAST_END)));
    }
  };

  const date = local ? addDays(local.date, dayOffset) : '';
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

  const liveTrip = trip.settings?.mode === 'live';
  const resumeTarget = liveTrip ? (likes > 0 ? '/now' : '/swipe') : likes > 0 ? '/plan' : '/swipe';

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
      <PrimaryButton
        title={busy ? 'Loading…' : !startPoint ? 'Choose a starting point' : confirmClear ? 'Yes, start over' : loadError ? 'Try again' : 'Next: your interests'}
        onPress={submit}
        disabled={!valid || busy}
      />
    </>
  ) : undefined;

  // The photo: the picked city when we have one, else a different ready city each day.
  const today = nowInZone(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
  const hero = destination
    ? (() => {
        const p = cityPhoto(destination.name);
        return p ? { name: destination.name, photo: p } : undefined;
      })()
    : cityOfTheDay(today.date);
  const kicker = destination && local ? `${partOfDay(local.time)} in ${destination.name} · ${local.time}` : `${partOfDay(today.time)} · wherever you've landed`;

  return (
    <Screen footer={footer} scrollToTopKey={newSearch} overlay={<FloatingBar />}>
      <PhotoHero uri={hero?.photo.uri} credit={hero ? `${hero.name} · ${hero.photo.credit}` : undefined} page={hero?.photo.page} height={250} label={hero ? `${hero.name}` : 'Warm evening colors'}>
        <View style={[styles.heroMark, { top: insets.top + 12 }]}>
          <Wordmark light />
        </View>
      </PhotoHero>
      <Text style={styles.kicker}>{kicker}</Text>
      <Text style={styles.headline} accessibilityRole="header">
        {trip.settings ? 'Plan a different day.' : destination ? `${destination.name}, ` : 'Got a few free hours? '}
        <Text style={styles.headlineAccent}>{trip.settings ? '' : destination ? 'here we go.' : 'Let’s spend them well.'}</Text>
      </Text>
      {destination ? <SampleDataBanner live={destination.origin === 'osm'} /> : null}

      {trip.settings && trip.data ? (
        <Pressable
          onPress={() => router.push(resumeTarget)}
          accessibilityRole="button"
          accessibilityLabel={`${liveTrip ? 'Continue live' : 'Continue your day'} in ${trip.data.destination.name}`}
          style={(state) => [styles.resume, focusRing(state)]}
        >
          <View style={styles.resumeIcon}>
            <Icon name="map" size={22} color="#fff" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.resumeKicker}>{liveTrip ? 'Continue live' : 'Continue your day'}</Text>
            <Text style={styles.resumeTitle}>{trip.data.destination.name}</Text>
            <Text style={styles.resumeSub}>
              {likes} liked · {trip.settings.date} · {trip.settings.startTime}–{trip.settings.endTime}
            </Text>
          </View>
          <Icon name="chevron-right" size={22} color="#fff" />
        </Pressable>
      ) : null}

      {/* Live mode is its own path: start from where you are, right now. Everything below plans a day ahead. */}
      <Pressable
        onPress={() => router.push('/go')}
        accessibilityRole="button"
        accessibilityLabel="I'm out right now: go live from where you are"
        style={(state) => [styles.live, focusRing(state)]}
      >
        <View style={styles.liveIcon}>
          <Icon name="radio" size={22} color={colors.night} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.liveKicker}>Live</Text>
          <Text style={styles.liveTitle}>I'm out right now</Text>
          <Text style={styles.liveSub}>Start from where you are, this minute. The app tells you what's now and what's next.</Text>
        </View>
        <Icon name="chevron-right" size={22} color="#fff" />
      </Pressable>
      <Text style={styles.orText}>Or plan a day ahead</Text>

      <Field label="City">
        {destination && !pickerOpen ? (
          <View style={styles.cityRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.cityName}>
                {destination.name}
                {destination.country ? `, ${destination.country}` : ''}
              </Text>
              <Text style={styles.citySummary} numberOfLines={2}>
                {destination.summary}
              </Text>
            </View>
            <Button title="Change" small variant="outline" onPress={() => setPickerOpen(true)} />
          </View>
        ) : (
          <CityPicker
            destinations={destinations}
            selectedId={destId}
            onSelect={(id) => {
              setDestId(id);
              setPickerOpen(false);
            }}
            onLoaded={(d) => {
              setDestinations((list) => [...list.filter((x) => x.id !== d.id), d]);
              setDestId(d.id);
              setPickerOpen(false);
            }}
          />
        )}
      </Field>

      {destination ? (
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

          <Field label="Until when?" hint={`Local time in ${destination.name} (now ${local?.time}). Tap a time to set it exactly.`}>
            <Row>
              <Chip label="Today" selected={dayOffset === 0} onPress={() => chooseDay(0)} />
              <Chip label="Tomorrow" selected={dayOffset === 1} onPress={() => chooseDay(1)} />
            </Row>
            <View style={styles.timeRow}>
              <Text style={styles.timeLabel}>Start</Text>
              <Stepper
                label="start time"
                value={startTime}
                onMinus={() => moveStart(-1)}
                onPlus={() => moveStart(1)}
                onPick={setStart}
                min={fromMinutes(earliestStart)}
                max={fromMinutes(LAST_START)}
                minusDisabled={toMinutes(startTime) <= earliestStart}
                plusDisabled={toMinutes(startTime) >= LAST_START}
              />
            </View>
            {!useDeadline ? (
              <View style={styles.timeRow}>
                <Text style={styles.timeLabel}>Until</Text>
                <Stepper
                  label="end time"
                  value={endTime}
                  onMinus={() => moveEnd(-1)}
                  onPlus={() => moveEnd(1)}
                  onPick={setEnd}
                  min={fromMinutes(toMinutes(startTime) + 60)}
                  max={fromMinutes(LAST_END)}
                  minusDisabled={toMinutes(endTime) <= toMinutes(startTime) + 60}
                  plusDisabled={toMinutes(endTime) >= LAST_END}
                />
              </View>
            ) : (
              <Text style={styles.subLabel}>Ends with your deadline below, under More options.</Text>
            )}
            <Text style={[styles.available, available < 60 && styles.availableBad]}>
              {available >= 60
                ? `You have ${formatDuration(available)} for sightseeing${deadline ? `, finishing by ${fromMinutes(toMinutes(deadlineAt) - buffer)}` : ''}.`
                : 'That leaves less than an hour. Adjust the times.'}
            </Text>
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
      ) : null}

      <View style={styles.footer}>
        <Text style={styles.footerLabel}>Optional</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' }}>
          <GoogleMeterChip />
          <Pressable
            onPress={() => router.push('/google')}
            accessibilityRole="link"
            style={(state) => [{ minHeight: 44, justifyContent: 'center', marginTop: space.xs }, focusRing(state)]}
          >
            <Text style={styles.link}>Google Places photos</Text>
          </Pressable>
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  heroMark: { position: 'absolute', left: space.lg },
  kicker: { color: colors.primary, fontSize: 12, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', marginTop: -28 },
  headline: { fontFamily: fonts.display, fontSize: 36, lineHeight: 40, letterSpacing: -1, color: colors.text, marginTop: 6, marginBottom: space.lg },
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
