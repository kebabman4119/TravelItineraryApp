/**
 * Live mode, step 1: "I'm out right now". Kept apart from planning ahead (app/index.tsx):
 * the start is where you are (your phone's location) and the time is now, so the only
 * question is how long you have. Then pick what you like and the day opens on the
 * Now screen (app/now.tsx) instead of the planner.
 */
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { AddressSearch } from '../src/components/AddressSearch';
import { Chip } from '../src/components/Chip';
import { CityPicker } from '../src/components/CityPicker';
import { Field, Row } from '../src/components/Field';
import { Icon } from '../src/components/Icon';
import { PrimaryButton } from '../src/components/PrimaryButton';
import { Text } from '../src/components/Text';
import { colors, fonts, radius, space } from '../src/components/theme';
import { Button, Notice, Screen, focusRing } from '../src/components/ui';
import { customPoint, CUSTOM_START_ID } from '../src/core/address';
import { cityAt, liveWindow } from '../src/core/live';
import { likedIds } from '../src/core/scoring';
import { formatDuration, nowInZone, toMinutes } from '../src/core/time';
import type { Destination, LatLng, PresetPoint, TripSettings } from '../src/core/types';
import { destinationCatalog, subscribeLiveUpdates } from '../src/data/sources';
import { getHere } from '../src/services/location';
import { tripKey } from '../src/services/storage';
import { useTrip } from '../src/state/TripContext';

const HOURS = [2, 3, 4, 6];
const HERE_NAME = 'Your location';

type Gps = { state: 'finding' } | { state: 'found'; location: LatLng } | { state: 'failed'; reason: string };

export default function GoLive() {
  const trip = useTrip();
  const [destinations, setDestinations] = useState<Destination[]>([]);
  const [destId, setDestId] = useState<string>();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [gps, setGps] = useState<Gps>({ state: 'finding' });
  const [otherStart, setOtherStart] = useState<PresetPoint>();
  const [hours, setHours] = useState(4);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let alive = true;
    const refresh = () => destinationCatalog.listDestinations().then((l) => alive && setDestinations(l));
    refresh();
    const off = subscribeLiveUpdates(refresh);
    return () => {
      alive = false;
      off();
    };
  }, []);

  const locate = () => {
    setGps({ state: 'finding' });
    getHere().then((r) => setGps(r.ok ? { state: 'found', location: r.location } : { state: 'failed', reason: r.reason }));
  };
  useEffect(() => {
    getHere().then((r) => setGps(r.ok ? { state: 'found', location: r.location } : { state: 'failed', reason: r.reason }));
  }, []);

  // The city you're standing in, once both the city list and your location are in (until you pick another).
  const here = gps.state === 'found' ? gps.location : undefined;
  const detected = useMemo(() => (here ? cityAt(destinations, here) : undefined), [here, destinations]);
  const destination = destinations.find((d) => d.id === (destId ?? detected?.id));
  // No city found from your location: ask for it.
  const showPicker = pickerOpen || (!destination && (gps.state === 'failed' || (gps.state === 'found' && destinations.length > 0)));
  // Your location only counts as the start when it is in (or near) the chosen city.
  const hereInCity = !!(here && destination && cityAt([destination], here));
  const start: PresetPoint | undefined = otherStart ?? (hereInCity && here ? customPoint(CUSTOM_START_ID, { name: HERE_NAME, location: here }) : undefined);
  const local = destination ? nowInZone(destination.timeZone) : undefined;
  const win = local ? liveWindow(local, hours) : undefined;
  const lateNight = !!local && toMinutes(local.time) >= 22 * 60 + 45;
  const actualMinutes = win ? toMinutes(win.endTime) - toMinutes(win.startTime) : 0;

  // A day planned ahead for today in this city can be followed live as it is.
  const saved = trip.settings;
  const savedLikes = likedIds(trip.profile).length;
  const followPlanned =
    saved && saved.mode !== 'live' && destination && local && saved.destinationId === destination.id && saved.date === local.date && savedLikes > 0 ? saved : undefined;
  const ongoing = saved && saved.mode === 'live' && trip.data && saved.date === nowInZone(trip.data.destination.timeZone).date ? saved : undefined;

  const go = async (settings: TripSettings, to: '/taste' | '/swipe' | '/now') => {
    setBusy(true);
    setError(undefined);
    try {
      await trip.startTrip(settings);
      router.push(to);
    } catch (e) {
      setError(`Couldn't load ${destination?.name ?? 'the city'}: ${(e as Error).message || 'unknown error'}. Check your connection and try again.`);
    } finally {
      setBusy(false);
    }
  };

  const submit = () => {
    if (!destination || !start || !win) return;
    const settings: TripSettings = {
      destinationId: destination.id,
      startPoint: start.location,
      startPointName: start.name,
      date: win.date,
      startTime: win.startTime,
      endTime: win.endTime,
      groupSize: saved?.groupSize ?? 1,
      walking: saved?.walking ?? 'moderate',
      budget: saved?.budget ?? 'medium',
      transport: saved?.transport ?? 'walk+transit',
      avoidFlaggedAreas: true,
      // You're out already: the day ends at the last place, not back here.
      roundTrip: false,
      interests: saved?.destinationId === destination.id ? saved.interests : [],
      mode: 'live',
    };
    const same = !!saved && tripKey(saved) === tripKey(settings) && savedLikes > 0;
    go(settings, same ? '/swipe' : '/taste');
  };

  return (
    <Screen
      footer={
        destination ? (
          <>
            {error ? (
              <Notice tone="danger" alert style={{ marginTop: 0, marginBottom: space.sm }}>
                {error}
              </Notice>
            ) : null}
            <PrimaryButton
              title={busy ? 'Loading…' : !start ? 'Choose where you are' : 'Next: what you like'}
              icon="arrow-right"
              onPress={submit}
              disabled={!start || busy || lateNight}
            />
          </>
        ) : undefined
      }
    >
      {/* Live has its own dark look, so it never blends into planning ahead. */}
      <View style={styles.band}>
        <View style={styles.badge}>
          <View style={styles.badgeDot} />
          <Text style={styles.badgeText}>Live mode</Text>
        </View>
        <Text style={styles.headline} accessibilityRole="header">
          Out right now? <Text style={styles.accent}>Start from here.</Text>
        </Text>
        <Text style={styles.sub}>No planning ahead: the day starts where you're standing, right now, and the app walks you through it one stop at a time.</Text>
      </View>

      {ongoing && trip.data ? (
        <ResumeCard title={`Continue live in ${trip.data.destination.name}`} sub={`Started ${ongoing.startTime} · until ${ongoing.endTime}`} onPress={() => router.push('/now')} />
      ) : null}

      <Field label="Where you are">
        <View style={styles.gpsRow}>
          <Icon name="locate-fixed" size={20} color={gps.state === 'found' ? colors.like : colors.muted} />
          <View style={{ flex: 1 }}>
            {gps.state === 'finding' ? (
              <Text style={styles.gpsText}>Finding your location…</Text>
            ) : gps.state === 'failed' ? (
              <Text style={styles.gpsText}>Couldn't get your location. {gps.reason}</Text>
            ) : destination && !hereInCity ? (
              <Text style={styles.gpsText}>Your location is outside {destination.name}. Pick where you are in the city below.</Text>
            ) : (
              <Text style={styles.gpsText}>
                Got it{destination ? `: you're in ${destination.name}` : ''}.{otherStart ? '' : ' Starting from right here.'}
              </Text>
            )}
          </View>
          {gps.state === 'finding' ? <ActivityIndicator /> : gps.state === 'failed' ? <Button title="Try again" small variant="outline" onPress={locate} /> : null}
        </View>
        {destination && !showPicker ? (
          <View style={styles.cityRow}>
            <Text style={styles.cityName}>
              {destination.name}
              {destination.country ? `, ${destination.country}` : ''}
            </Text>
            <Button title="Change city" small variant="outline" onPress={() => setPickerOpen(true)} />
          </View>
        ) : showPicker ? (
          <CityPicker
            destinations={destinations}
            selectedId={destId}
            onSelect={(id) => {
              setDestId(id);
              setOtherStart(undefined);
              setPickerOpen(false);
            }}
            onLoaded={(d) => {
              setDestinations((list) => [...list.filter((x) => x.id !== d.id), d]);
              setDestId(d.id);
              setOtherStart(undefined);
              setPickerOpen(false);
            }}
          />
        ) : null}
        {destination && (!hereInCity || otherStart) ? (
          <>
            <Row>
              {hereInCity && here ? <Chip label={HERE_NAME} icon="locate-fixed" selected={!otherStart} onPress={() => setOtherStart(undefined)} /> : null}
              {destination.presetPoints.slice(0, 6).map((p) => (
                <Chip key={p.id} label={p.name} selected={otherStart?.id === p.id} onPress={() => setOtherStart(p)} />
              ))}
            </Row>
            <AddressSearch bbox={destination.bbox} cityName={destination.name} label="Or search for where you are" onPick={(a) => setOtherStart(customPoint(CUSTOM_START_ID, a))} />
          </>
        ) : destination && hereInCity ? (
          <Pressable onPress={() => setOtherStart(destination.presetPoints[0])} accessibilityRole="button" style={(state) => [styles.linkBox, focusRing(state)]}>
            <Text style={styles.link}>Not quite right? Pick a place instead</Text>
          </Pressable>
        ) : null}
      </Field>

      {destination && local && win ? (
        <Field label="How long do you have?" hint={`Starting now, ${local.time} in ${destination.name}.`}>
          <Row>
            {HOURS.map((h) => (
              <Chip key={h} label={`${h} hours`} selected={hours === h} onPress={() => setHours(h)} />
            ))}
          </Row>
          <Text style={styles.until}>
            {lateNight ? "It's too late tonight to start a day here." : `Until ${win.endTime} · ${formatDuration(actualMinutes)}`}
          </Text>
        </Field>
      ) : null}

      {followPlanned ? (
        <ResumeCard
          title="Follow today's plan live instead"
          sub={`Your planned day here · ${followPlanned.startTime}–${followPlanned.endTime}`}
          onPress={() => go({ ...followPlanned, mode: 'live' }, '/now')}
        />
      ) : null}
    </Screen>
  );
}

function ResumeCard({ title, sub, onPress }: { title: string; sub: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={title} style={(state) => [styles.resume, focusRing(state)]}>
      <View style={{ flex: 1 }}>
        <Text style={styles.resumeTitle}>{title}</Text>
        <Text style={styles.resumeSub}>{sub}</Text>
      </View>
      <Icon name="chevron-right" size={22} color="#fff" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  band: { backgroundColor: colors.night, marginHorizontal: -space.lg, marginTop: -space.lg, paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.xl, marginBottom: space.lg },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' },
  badgeDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.glow },
  badgeText: { color: colors.glow, fontWeight: '700', fontSize: 12, letterSpacing: 1, textTransform: 'uppercase' },
  headline: { fontFamily: fonts.display, fontSize: 34, lineHeight: 39, letterSpacing: -0.8, color: '#fff', marginTop: space.md },
  accent: { fontFamily: fonts.displayItalic, color: colors.sun },
  sub: { color: 'rgba(255,255,255,0.78)', fontSize: 15, lineHeight: 21, marginTop: space.sm },
  gpsRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.md, backgroundColor: colors.surface, marginBottom: space.md },
  gpsText: { color: colors.text, fontSize: 15 },
  cityRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.sm },
  cityName: { fontSize: 20, fontFamily: fonts.display, color: colors.text, flex: 1 },
  linkBox: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  link: { color: colors.link, fontSize: 14, fontWeight: '600', textDecorationLine: 'underline' },
  until: { marginTop: space.md, color: colors.primary, fontWeight: '600', fontSize: 15 },
  resume: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.night, borderRadius: radius.lg, padding: space.lg, marginVertical: space.md },
  resumeTitle: { color: '#fff', fontSize: 18, fontFamily: fonts.display },
  resumeSub: { color: 'rgba(255,255,255,0.75)', fontSize: 13, marginTop: 2 },
});
