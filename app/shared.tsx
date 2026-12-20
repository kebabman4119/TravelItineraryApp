/**
 * A day someone shared: read-only, no sign-in, nothing saved. The whole day is
 * packed into the link after "#d=" (see src/core/sharedDay.ts), so opening it
 * needs no account and no server. Reading it never touches the viewer's own trip.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Image, Linking, Platform, Pressable, StyleSheet, View } from 'react-native';

import { Icon, VEHICLE_ICON } from '../src/components/Icon';
import { dayName, dayPart, PhotoStrip, stripPhotos } from '../src/components/PhotoStrip';
import { PlaceArt } from '../src/components/PlaceArt';
import { PrimaryButton } from '../src/components/PrimaryButton';
import { RouteMap } from '../src/components/RouteMap';
import { Text } from '../src/components/Text';
import { CATEGORY_STYLE, colors, fonts, radius, space } from '../src/components/theme';
import { Centered, Screen, SectionTitle, focusRing } from '../src/components/ui';
import { directionsUrl } from '../src/core/googleMaps';
import { RIDE_COLOR } from '../src/core/mapHtml';
import { decodeSharedDay, sharedMapData, sharedPayloadFrom, type SharedDay, type SharedLeg } from '../src/core/sharedDay';
import { formatDuration, fromMinutes, toMinutes } from '../src/core/time';
import { config } from '../src/services/config';

function readLink(param?: string | string[]): SharedDay | undefined {
  const fromParam = typeof param === 'string' ? param : undefined;
  const fromUrl = Platform.OS === 'web' && typeof window !== 'undefined' ? sharedPayloadFrom(window.location.hash || window.location.search) : undefined;
  const payload = fromUrl ?? fromParam;
  return payload ? decodeSharedDay(payload) : undefined;
}

export default function Shared() {
  const params = useLocalSearchParams<{ d?: string }>();
  // Read once: the link doesn't change while the page is open.
  const [day] = useState(() => readLink(params.d));
  const mapData = useMemo(() => (day ? sharedMapData(day) : undefined), [day]);

  if (!day || !mapData) {
    return (
      <Centered>
        <Text style={styles.brokenTitle} accessibilityRole="header">
          This link doesn&apos;t open a day
        </Text>
        <Text style={[styles.sub, { textAlign: 'center', marginBottom: space.lg, maxWidth: 380 }]}>
          It may have been cut off when it was copied. Ask for the link again, or plan a day of your own.
        </Text>
        <PrimaryButton title="Plan my own day" onPress={() => router.replace('/')} />
      </Centered>
    );
  }

  const legs = [...day.stops.map((s) => s.legIn), ...(day.end ? [day.end.leg] : [])];
  const walk = legs.filter((l) => l.kind === 'walk');
  const rides = legs.length - walk.length;
  const walkKm = walk.reduce((n, l) => n + l.meters, 0) / 1000;
  const route = [day.start.at, ...day.stops.map((s) => s.at), ...(day.end ? [day.end.at] : [])];
  const mapsUrl = day.stops.length && route.length <= 11 ? directionsUrl(route, rides ? 'transit' : 'walking') : undefined;
  // Each reservation sits before the first stop that starts after it; later ones go at the end.
  const resBefore = (idx: number) =>
    day.reservations.filter((r) => {
      const first = day.stops.findIndex((s) => toMinutes(s.arrive) > toMinutes(r.time));
      return (first === -1 ? day.stops.length : first) === idx;
    });

  return (
    <Screen
      footer={
        <PrimaryButton title={`Plan your own day in ${day.city}`} onPress={() => router.replace('/')} />
      }
    >
      <PhotoStrip
        photos={stripPhotos(day.stops.map((s) => (s.photo ? { name: s.name, photoUrl: s.photo } : undefined)), day.city)}
        kicker={`${dayName(day.date)} · ${day.startTime}–${day.endsAt} · ${day.stops.length} stop${day.stops.length === 1 ? '' : 's'}`}
        title={`A ${dayPart(day.startTime)} in ${day.city}`}
      />
      <View style={styles.sharedBadge}>
        <Icon name="link" size={14} color={colors.accent} />
        <Text style={styles.sharedText}>Shared with you · no sign-in needed</Text>
      </View>

      <View style={styles.stats}>
        <Stat label="Walking" value={`${walkKm.toFixed(1)} km${rides ? ` + ${rides} ride${rides > 1 ? 's' : ''}` : ''}`} />
        <Stat label="Starts" value={`${day.startTime} · ${day.start.name}`} />
      </View>

      {day.stops.length ? (
        <View>
          <SectionTitle>Map</SectionTitle>
          <RouteMap data={mapData} source={{ styleUrl: config.mapStyleUrl, tileUrl: config.mapTileUrl }} height={340} />
          {mapsUrl ? (
            <Pressable
              onPress={() => Linking.openURL(mapsUrl)}
              accessibilityRole="link"
              accessibilityLabel="Open the whole route in Google Maps"
              style={(state) => [styles.gmBtn, focusRing(state)]}
            >
              <Icon name="navigation" size={15} color="#fff" style={{ marginRight: 6 }} />
              <Text style={styles.gmText}>Open route in Google Maps ↗</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      <SectionTitle>Schedule</SectionTitle>
      <Row time={day.startTime} title={`Start at ${day.start.name}`} />
      {day.stops.map((s, i) => {
        const cat = s.category ? CATEGORY_STYLE[s.category] : undefined;
        return (
          <View key={`${i}-${s.name}`}>
            {resBefore(i).map((r) => (
              <Reservation key={`${r.time}-${r.title}`} r={r} />
            ))}
            <Leg leg={s.legIn} />
            <View style={styles.stop}>
              <Text style={styles.time}>{s.arrive}</Text>
              <View style={[styles.thumb, { backgroundColor: cat?.color ?? colors.surface }]}>
                {s.photo ? (
                  <Image source={{ uri: s.photo }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors />
                ) : s.category ? (
                  <PlaceArt id={s.name} category={s.category} label={false} thumb />
                ) : null}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.stopName}>
                  {i + 1}. {s.name}
                </Text>
                <Text style={styles.meta}>
                  {s.wait ? `Opens ${fromMinutes(toMinutes(s.arrive) + s.wait)} · ` : ''}
                  {formatDuration(s.stay)} · leave {s.depart}
                  {s.meal ? ' · meal stop' : ''}
                </Text>
                {s.note ? <Text style={styles.note}>“{s.note}”</Text> : null}
              </View>
            </View>
          </View>
        );
      })}
      {resBefore(day.stops.length).map((r) => (
        <Reservation key={`${r.time}-${r.title}`} r={r} />
      ))}
      {day.end ? (
        <>
          <Leg leg={day.end.leg} />
          <Row time={day.endsAt} title={day.end.isStart ? `Back at ${day.end.name}` : `End at ${day.end.name}`} />
        </>
      ) : null}

      <Text style={styles.small}>
        Times are estimates from the day it was planned. Opening hours and conditions change, so check before you go.
      </Text>
    </Screen>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flexShrink: 1 }}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

function Row({ time, title }: { time: string; title: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.time}>{time}</Text>
      <View style={styles.dot} />
      <Text style={[styles.stopName, { flex: 1 }]}>{title}</Text>
    </View>
  );
}

function Reservation({ r }: { r: SharedDay['reservations'][number] }) {
  return (
    <View style={styles.res} accessibilityLabel={`Reservation ${r.title} at ${r.time}`}>
      <Text style={styles.time}>{r.time}</Text>
      <View style={[styles.dot, { backgroundColor: colors.reservation }]} />
      <View style={{ flex: 1 }}>
        <Text style={styles.stopName}>{r.title}</Text>
        <Text style={styles.meta}>Reservation · {formatDuration(r.minutes)}</Text>
      </View>
    </View>
  );
}

function Leg({ leg }: { leg: SharedLeg }) {
  const km = `${(leg.meters / 1000).toFixed(1)} km`;
  return (
    <View style={styles.leg}>
      <View style={[styles.legLine, leg.kind === 'ride' ? styles.legLineRide : leg.kind === 'taxi' ? styles.legLineTaxi : null]} />
      <View style={{ flex: 1, paddingVertical: 4 }}>
        {leg.kind === 'walk' ? (
          <Text style={styles.legText}>
            Walk {formatDuration(leg.minutes)} · {km}
            {leg.street ? ' · via streets' : ''}
          </Text>
        ) : leg.kind === 'taxi' ? (
          <View style={styles.rideHead}>
            <Icon name="car-taxi-front" size={16} color={colors.muted} />
            <Text style={styles.rideTitle}>
              {leg.road ? 'Taxi' : 'Transit or taxi'} · about {formatDuration(leg.minutes)} · {km}
            </Text>
          </View>
        ) : (
          <>
            <View style={styles.rideHead}>
              <Icon name={VEHICLE_ICON[leg.vehicle]} size={16} color={RIDE_COLOR} />
              <Text style={[styles.rideTitle, { flex: 1 }]}>{leg.title}</Text>
            </View>
            <Text style={styles.legSub}>
              {formatDuration(leg.minutes)} door to door · {km}
            </Text>
            {leg.steps.map((st, i) => (
              <Text key={i} style={styles.step}>
                {i + 1}. {st}
              </Text>
            ))}
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  brokenTitle: { fontSize: 24, fontFamily: fonts.display, color: colors.text, marginBottom: 8, textAlign: 'center' },
  sub: { color: colors.text, fontSize: 15 },
  small: { color: colors.muted, fontSize: 13, marginTop: space.lg },
  sharedBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', backgroundColor: colors.accentSoft, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5, marginTop: space.md },
  sharedText: { color: colors.accent, fontSize: 12, fontWeight: '700' },
  stats: { flexDirection: 'row', flexWrap: 'wrap', marginTop: space.md, columnGap: space.xl, rowGap: space.sm },
  statLabel: { fontSize: 11, fontWeight: '600', color: colors.muted, textTransform: 'uppercase', letterSpacing: 0.8 },
  statValue: { fontSize: 15, fontWeight: '700', color: colors.text, marginTop: 4 },
  gmBtn: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.mapsBlue, borderRadius: radius.md, minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, marginTop: 8, alignSelf: 'flex-start' },
  gmText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  row: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 6 },
  res: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 10, backgroundColor: colors.reservationBg, borderRadius: radius.md, marginVertical: 4, paddingRight: 10 },
  stop: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 8 },
  time: { width: 54, fontFamily: fonts.display, fontSize: 18, color: colors.text, paddingTop: 4, fontVariant: ['tabular-nums'] },
  dot: { width: 12, height: 12, borderRadius: 6, marginTop: 9, marginLeft: 10, marginRight: 20, backgroundColor: colors.text },
  thumb: { width: 56, height: 56, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', marginRight: space.md, overflow: 'hidden' },
  stopName: { fontSize: 19, lineHeight: 23, fontFamily: fonts.display, color: colors.text, paddingTop: 2 },
  meta: { color: colors.muted, fontSize: 13, marginTop: 2 },
  note: { color: colors.text, fontSize: 13, marginTop: 4, fontStyle: 'italic' },
  leg: { flexDirection: 'row', paddingLeft: 54 },
  legLine: { width: 0, borderLeftWidth: 2, borderStyle: 'dashed', borderColor: colors.primary, opacity: 0.5, marginLeft: 15, marginRight: 17, minHeight: 34 },
  legLineRide: { width: 4, borderLeftWidth: 0, marginLeft: 14, marginRight: 16, backgroundColor: RIDE_COLOR, opacity: 1 },
  legLineTaxi: { borderColor: colors.muted },
  legText: { color: colors.text, fontSize: 13 },
  legSub: { color: colors.muted, fontSize: 13 },
  rideHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  rideTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  step: { color: colors.text, fontSize: 13, marginTop: 2 },
});
