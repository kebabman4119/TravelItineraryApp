/**
 * Step 1 of planning: the city. A photo, one question and the city search. Your current day
 * stays one tap away under "Continue your day". Picking a city goes to step 2 (/start).
 * Live mode is its own tab in the bottom bar, so it never mixes with planning ahead.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../src/components/Text';

import { CityPicker } from '../src/components/CityPicker';
import { GoogleMeterChip } from '../src/components/GoogleMeter';
import { Icon } from '../src/components/Icon';
import { colors, fonts, radius, shadow, space } from '../src/components/theme';
import { Centered, Screen, focusRing } from '../src/components/ui';
import { likedIds } from '../src/core/scoring';
import { nowInZone } from '../src/core/time';
import type { Destination } from '../src/core/types';
import { destinationCatalog, subscribeLiveUpdates } from '../src/data/sources';
import { useTrip } from '../src/state/TripContext';
import { cityOfTheDay } from '../src/data/cityPhotos';
import { PhotoHero, useInsets } from '../src/components/Hero';
import { Wordmark } from '../src/components/Logo';
import { StepProgress } from '../src/components/StepProgress';
import { dayLabel } from '../src/components/DayPicker';

/** "Morning", "Afternoon"…, from a local HH:MM. */
function partOfDay(time: string): string {
  const h = Number(time.slice(0, 2));
  return h < 5 ? 'Late night' : h < 12 ? 'Morning' : h < 17 ? 'Afternoon' : h < 21 ? 'Evening' : 'Night';
}

export default function ChooseCity() {
  const trip = useTrip();
  const insets = useInsets();
  const [destinations, setDestinations] = useState<Destination[]>([]);
  // "New search" sends a fresh value here: the page scrolls back to the search.
  const { newSearch } = useLocalSearchParams<{ newSearch?: string }>();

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

  if (!trip.ready) {
    return (
      <Centered>
        <ActivityIndicator />
      </Centered>
    );
  }

  const pick = (id: string) => router.push({ pathname: '/start', params: { city: id } });
  const likes = likedIds(trip.profile).length;
  const planned = trip.settings && trip.data && trip.settings.mode !== 'live' ? trip.settings : undefined;
  const today = nowInZone(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
  const hero = cityOfTheDay(today.date);

  return (
    <Screen scrollToTopKey={newSearch}>
      <PhotoHero uri={hero?.photo.uri} credit={hero ? `${hero.name} · ${hero.photo.credit}` : undefined} page={hero?.photo.page} height={250} label={hero ? `${hero.name}` : 'Warm evening colors'}>
        <View style={[styles.heroTop, { top: insets.top + 12 }]}>
          <Wordmark light />
          <View style={{ width: 150 }}>
            <StepProgress step={1} light compact />
          </View>
        </View>
      </PhotoHero>
      <Text style={styles.kicker}>{partOfDay(today.time)} · wherever you've landed</Text>
      <Text style={styles.headline} accessibilityRole="header">
        Where are you <Text style={styles.headlineAccent}>spending the day?</Text>
      </Text>

      {planned && trip.data ? (
        <Pressable
          onPress={() => router.push(likes > 0 ? '/plan' : '/swipe')}
          accessibilityRole="button"
          accessibilityLabel={`Continue your day in ${trip.data.destination.name}`}
          style={(state) => [styles.resume, focusRing(state)]}
        >
          <View style={styles.resumeIcon}>
            <Icon name="map" size={22} color="#fff" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.resumeKicker}>Continue your day</Text>
            <Text style={styles.resumeTitle}>{trip.data.destination.name}</Text>
            <Text style={styles.resumeSub}>
              {likes} liked · {dayLabel(planned.date, today.date)} · {planned.startTime}–{planned.endTime}
            </Text>
          </View>
          <Icon name="chevron-right" size={22} color="#fff" />
        </Pressable>
      ) : null}

      <CityPicker
        destinations={destinations}
        onSelect={pick}
        onLoaded={(d) => {
          setDestinations((list) => [...list.filter((x) => x.id !== d.id), d]);
          pick(d.id);
        }}
      />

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
  heroTop: { position: 'absolute', left: space.lg, right: space.lg, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  kicker: { color: colors.primary, fontSize: 12, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', marginTop: -28 },
  headline: { fontFamily: fonts.display, fontSize: 36, lineHeight: 40, letterSpacing: -1, color: colors.text, marginTop: 6, marginBottom: space.lg },
  headlineAccent: { fontFamily: fonts.displayItalic, color: colors.primary },
  resume: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.accent, borderRadius: radius.lg, padding: space.lg, marginBottom: space.xl, ...shadow.card },
  resumeIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center', marginRight: space.md },
  resumeKicker: { color: '#CFE3E8', fontSize: 11, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', marginBottom: 2 },
  resumeTitle: { color: '#FFFFFF', fontSize: 20, fontFamily: fonts.display },
  resumeSub: { color: '#E3EEF0', fontSize: 13, marginTop: 2 },
  footer: { marginTop: space.xxl, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  footerLabel: { fontSize: 12, color: colors.muted, textTransform: 'uppercase', letterSpacing: 0.5 },
  link: { color: colors.link, fontSize: 14, fontWeight: '600', textDecorationLine: 'underline' },
});
