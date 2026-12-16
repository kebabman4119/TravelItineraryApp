/** Step 1: trip setup. Where, when, deadline, group and pace. */
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { Chip } from '../src/components/Chip';
import { CityPicker } from '../src/components/CityPicker';
import { Field, Row } from '../src/components/Field';
import { PrimaryButton } from '../src/components/PrimaryButton';
import { GoogleMeterChip } from '../src/components/GoogleMeter';
import { AdvisoryNote } from '../src/components/AdvisoryNote';
import { SampleDataBanner } from '../src/components/SampleDataBanner';
import { Segmented } from '../src/components/Segmented';
import { Stepper } from '../src/components/Stepper';
import { colors } from '../src/components/theme';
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
import { destinationCatalog, loadDestinationData, subscribeLiveUpdates } from '../src/data/sources';
import { useTrip } from '../src/state/TripContext';

const DEADLINE_KINDS: { value: HardDeadline['kind']; label: string }[] = [
  { value: 'flight', label: 'Flight' },
  { value: 'ship', label: 'Ship' },
  { value: 'train', label: 'Train' },
  { value: 'meeting', label: 'Meeting' },
  { value: 'other', label: 'Other' },
];

const step = (t: string, by: number) => fromMinutes(toMinutes(t) + by);

export default function Setup() {
  const trip = useTrip();
  const [destinations, setDestinations] = useState<Destination[]>([]);
  const [destId, setDestId] = useState<string>();
  const [startPointId, setStartPointId] = useState<string>();
  const [dayOffset, setDayOffset] = useState(0);
  const [startTime, setStartTime] = useState('10:00');
  const [endTime, setEndTime] = useState('14:00');
  const [useDeadline, setUseDeadline] = useState(false);
  const [deadlineKind, setDeadlineKind] = useState<HardDeadline['kind']>('flight');
  const [returnPointId, setReturnPointId] = useState<string>();
  const [deadlineAt, setDeadlineAt] = useState('17:00');
  const [buffer, setBuffer] = useState(DEFAULT_DEADLINE_BUFFER_MINUTES);
  const [groupSize, setGroupSize] = useState(1);
  const [walking, setWalking] = useState<WalkingAbility>('moderate');
  const [budget, setBudget] = useState<BudgetLevel>('medium');
  const [transport, setTransport] = useState<TransportMode>('walk');
  const [avoidFlagged, setAvoidFlagged] = useState(true);
  const [busy, setBusy] = useState(false);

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

  // Pre-fill from the last saved trip, once.
  useEffect(() => {
    const s = trip.settings;
    if (!trip.ready || !s) return;
    setDestId(s.destinationId);
    setGroupSize(s.groupSize);
    setWalking(s.walking);
    setBudget(s.budget);
    setTransport(s.transport);
    setAvoidFlagged(s.avoidFlaggedAreas !== false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip.ready]);

  const destination = destinations.find((d) => d.id === destId);
  const local = useMemo(() => (destination ? nowInZone(destination.timeZone) : undefined), [destination?.id]);


  // When the city changes, default start point and times to "now" there.
  useEffect(() => {
    if (!destination || !local) return;
    const center = destination.presetPoints.find((p) => p.kind === 'city-center') ?? destination.presetPoints[0];
    setStartPointId(center?.id);
    setReturnPointId(center?.id);
    // Default to "now" there; in the middle of the night, suggest 09:00 instead
    // (today if it's early morning, tomorrow if it's late evening).
    const nowMin = toMinutes(local.time);
    const tooLate = nowMin > 20 * 60;
    const tooEarly = nowMin < 7 * 60;
    const start = tooLate || tooEarly ? 9 * 60 : roundUpTo(nowMin, 15);
    setStartTime(fromMinutes(start));
    setEndTime(fromMinutes(Math.min(start + 4 * 60, 23 * 60 + 45)));
    setDeadlineAt(fromMinutes(Math.min(start + 6 * 60, 23 * 60 + 45)));
    setDayOffset(tooLate ? 1 : 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [destination?.id]);

  const startPoint = destination?.presetPoints.find((p) => p.id === startPointId);
  const [flaggedCount, setFlaggedCount] = useState(0);
  useEffect(() => {
    if (!destination) return;
    loadDestinationData(destination.id)
      .then((d) =>
        setFlaggedCount(
          d.neighborhoods.features.filter((f) => f.properties.visitorStatus.startsWith('avoid')).length,
        ),
      )
      .catch(() => setFlaggedCount(0));
  }, [destination]);
  const returnPoint = destination?.presetPoints.find((p) => p.id === returnPointId);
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

  const submit = async () => {
    if (!destination || !startPoint || !local) return;
    setBusy(true);
    const settings: TripSettings = {
      destinationId: destination.id,
      startPoint: startPoint.location,
      startPointName: startPoint.name,
      date: addDays(local.date, dayOffset),
      startTime,
      endTime,
      deadline,
      groupSize,
      walking,
      budget,
      transport,
      avoidFlaggedAreas: avoidFlagged,
      interests: trip.settings?.destinationId === destination.id ? trip.settings.interests : [],
    };
    await trip.startTrip(settings);
    setBusy(false);
    router.push('/taste');
  };

  if (!trip.ready) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <SampleDataBanner live={destination?.origin === 'osm'} />
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <GoogleMeterChip />
        <Pressable onPress={() => router.push('/google')} accessibilityRole="link" style={{ marginTop: 8, marginLeft: 8 }}>
          <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '700', textDecorationLine: 'underline' }}>Google photos</Text>
        </Pressable>
      </View>
      <Text style={styles.title}>Where are you?</Text>

      <Field label="City">
        <CityPicker
          destinations={destinations}
          selectedId={destId}
          onSelect={setDestId}
          onLoaded={(d) => {
            setDestinations((list) => [...list.filter((x) => x.id !== d.id), d]);
            setDestId(d.id);
          }}
        />
      </Field>

      {destination ? (
        <>
          <Field label="Starting from">
            <Row>
              {destination.presetPoints.map((p) => (
                <Chip key={p.id} label={p.name} selected={p.id === startPointId} onPress={() => setStartPointId(p.id)} />
              ))}
            </Row>
          </Field>

          <Field label="When" hint={`Local time in ${destination.name} (now ${local?.time}).`}>
            <Row>
              <Chip label="Today" selected={dayOffset === 0} onPress={() => setDayOffset(0)} />
              <Chip label="Tomorrow" selected={dayOffset === 1} onPress={() => setDayOffset(1)} />
            </Row>
            <View style={styles.timeRow}>
              <Text style={styles.timeLabel}>Start</Text>
              <Stepper
                label="start time"
                value={startTime}
                onMinus={() => setStartTime(step(startTime, -15))}
                onPlus={() => setStartTime(step(startTime, 15))}
              />
            </View>
            {!useDeadline ? (
              <View style={styles.timeRow}>
                <Text style={styles.timeLabel}>End</Text>
                <Stepper
                  label="end time"
                  value={endTime}
                  onMinus={() => setEndTime(step(endTime, -15))}
                  onPlus={() => setEndTime(step(endTime, 15))}
                />
              </View>
            ) : null}
          </Field>

          <Field label="Something you can't miss?" hint="A flight, ship, train or meeting. Your day will end back there in time.">
            <View style={styles.switchRow}>
              <Text style={styles.switchLabel}>Hard deadline</Text>
              <Switch value={useDeadline} onValueChange={setUseDeadline} />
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
                  {destination.presetPoints.map((p) => (
                    <Chip key={p.id} label={p.name} selected={p.id === returnPointId} onPress={() => setReturnPointId(p.id)} />
                  ))}
                </Row>
                <View style={styles.timeRow}>
                  <Text style={styles.timeLabel}>By</Text>
                  <Stepper
                    label="deadline"
                    value={deadlineAt}
                    onMinus={() => setDeadlineAt(step(deadlineAt, -15))}
                    onPlus={() => setDeadlineAt(step(deadlineAt, 15))}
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
                  />
                </View>
              </View>
            ) : null}
            <Text style={[styles.available, available < 60 && styles.availableBad]}>
              {available >= 60
                ? `You have ${formatDuration(available)} for sightseeing${deadline ? `, finishing by ${fromMinutes(toMinutes(deadlineAt) - buffer)}` : ''}.`
                : 'That leaves less than an hour. Adjust the times.'}
            </Text>
          </Field>

          <Field label="Group size">
            <Stepper
              label="group size"
              value={`${groupSize} ${groupSize === 1 ? 'person' : 'people'}`}
              onMinus={() => setGroupSize(Math.max(1, groupSize - 1))}
              onPlus={() => setGroupSize(Math.min(20, groupSize + 1))}
              minusDisabled={groupSize <= 1}
            />
          </Field>

          <Field label="How much walking?">
            <Segmented
              value={walking}
              onChange={setWalking}
              options={[
                { value: 'easy', label: 'Easy' },
                { value: 'moderate', label: 'Moderate' },
                { value: 'lots', label: 'Lots' },
              ]}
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

          <Field
            label="Avoid flagged areas"
            hint={
              destination.origin === 'osm'
                ? `No neighborhood-level safety source has been checked for ${destination.name}, so no areas are flagged and neighborhoods show "Caution unknown". The country-level UK travel advice is shown below. Check local advice.`
                : 'Skip places in, and routes through, neighborhoods that official sources flag to avoid. Conditions change; use your own judgment.'
            }
          >
            <View style={styles.switchRow}>
              <Text style={styles.switchLabel}>
                {flaggedCount ? `${flaggedCount} flagged area${flaggedCount > 1 ? 's' : ''} in ${destination.name}` : `No areas flagged in ${destination.name} right now`}
              </Text>
              <Switch value={avoidFlagged} onValueChange={setAvoidFlagged} />
            </View>
          </Field>

          <AdvisoryNote country={destination.country} />
          <View style={{ height: 14 }} />

          <PrimaryButton title={busy ? 'Loading…' : 'Next: your interests'} onPress={submit} disabled={!valid || busy} />
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, paddingBottom: 48, maxWidth: 640, width: '100%', alignSelf: 'center' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 26, fontWeight: '800', marginBottom: 16, color: colors.text },
  city: { padding: 14, borderRadius: 12, backgroundColor: colors.surface, marginBottom: 10, borderWidth: 2, borderColor: 'transparent' },
  citySelected: { borderColor: colors.primary, backgroundColor: '#E8F4EF' },
  cityName: { fontSize: 17, fontWeight: '700', color: colors.text },
  citySummary: { marginTop: 3, color: colors.muted, fontSize: 13 },
  timeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 },
  timeLabel: { fontSize: 15, color: colors.text, width: 70 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  switchLabel: { fontSize: 15, color: colors.text },
  deadlineBox: { marginTop: 12, padding: 12, borderRadius: 12, backgroundColor: colors.surface },
  subLabel: { fontSize: 13, fontWeight: '600', color: colors.muted, marginTop: 6, marginBottom: 6 },
  available: { marginTop: 12, color: colors.primary, fontWeight: '600' },
  availableBad: { color: colors.nope },
});
