/**
 * One way between two places, as the schedule shows it: the walk, the transit
 * ride (line, stops, numbered steps) or the taxi, with any flagged areas on the
 * way and a Google Maps link. Shared by the plan and the live Now screen.
 */
import type { ReactNode } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { cautionStyle } from './CautionBadge';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';
import { colors } from './theme';
import { focusRing } from './ui';
import { directionsUrl } from '../core/googleMaps';
import { RIDE_COLOR } from '../core/mapHtml';
import { formatDuration } from '../core/time';
import { modeWord, segmentHead, transitKey } from '../core/transitRides';
import type { NeighborhoodProperties, RideSegment, RouteLeg, TransitRide, TransitVehicle } from '../core/types';
import type { RideLookup } from '../state/useTransitRides';

/** "bus 210", "tram 15E", "the Jubilee line (Underground)". */
function takeWhat(ride: RideSegment): string {
  const word = modeWord(ride);
  if (ride.line.startsWith(`${word} `)) return `${word.toLowerCase()} ${ride.line.slice(word.length + 1)}`;
  return `the ${ride.line} (${word})`;
}

/** Line icon for each kind of ride (the core's emoji stay in shared text). */
export const VEHICLE_ICON: Record<TransitVehicle, IconName> = {
  subway: 'train-front-tunnel',
  light_rail: 'tram-front',
  train: 'train-front',
  monorail: 'train-front',
  tram: 'tram-front',
  bus: 'bus',
  trolleybus: 'bus',
  ferry: 'ship',
};

export function RideSteps({ ride }: { ride: TransitRide }) {
  const take = (seg: RideSegment) =>
    `Take ${takeWhat(seg)}${seg.towards ? ` towards ${seg.towards}` : ''} for ${seg.stopCount} stop${seg.stopCount > 1 ? 's' : ''} (about ${seg.rideMinutes} min, plus ~${seg.waitMinutes} min wait)`;
  const second = ride.change?.ride;
  const steps: ReactNode[] = [
    <>Walk {ride.walkToMinutes} min to <Text style={styles.rideStop}>{ride.boardName}</Text></>,
    take(ride),
  ];
  if (second) {
    steps.push(
      <>
        Get off at <Text style={styles.rideStop}>{ride.alightName}</Text> and change
        {ride.change!.walkMinutes > 1 ? ` (walk ${ride.change!.walkMinutes} min to ${second.boardName})` : ''}
      </>,
      take(second),
    );
  }
  const last = second ?? ride;
  steps.push(
    <>
      Get off at <Text style={styles.rideStop}>{last.alightName}</Text>, walk {ride.walkFromMinutes} min
    </>,
  );
  return (
    <View style={styles.rideSteps}>
      {steps.map((st, i) => (
        <Text key={i} style={styles.rideStep}>
          {i + 1}. {st}
        </Text>
      ))}
    </View>
  );
}

/** Google Maps transit directions for one ride: live departures, and a way to go when no line was found. */
export function MapsTransitLink({ leg, live }: { leg: RouteLeg; live: boolean }) {
  if (!leg.points || leg.points.length < 2) return null;
  const url = directionsUrl([leg.points[0], leg.points[leg.points.length - 1]], 'transit');
  return (
    <Pressable onPress={() => Linking.openURL(url)} accessibilityRole="link" hitSlop={8} style={(state) => [{ alignSelf: 'flex-start', marginTop: 2 }, focusRing(state)]}>
      <Text style={styles.orderLink}>{live ? 'Live times in Google Maps ↗' : 'Transit directions in Google Maps ↗'}</Text>
    </Pressable>
  );
}

/** What a transit leg without a real ride says about itself. */
function estimateLine(leg: RouteLeg, lookup: RideLookup | undefined): string {
  if (leg.provider === 'osrm') {
    const why = lookup === 'loading' ? 'Still looking for a transit line nearby. ' : lookup === 'failed' ? "Couldn't reach transit data. " : '';
    const note = leg.note ? `${leg.note} ` : '';
    return `${note}${why}By road, with a few minutes to get a taxi and city traffic added. Google Maps below has transit options.`;
  }
  if (lookup === 'loading') return 'Looking up lines and stops nearby…';
  if (lookup === 'failed') return "Couldn't reach transit data, so this time is a rough estimate. Google Maps below has the real route.";
  if (leg.note) return leg.note;
  return 'Rough estimate. Google Maps below has the real route, or take a taxi.';
}

export function Leg({
  leg,
  nb,
  lookup,
  bare,
}: {
  leg: RouteLeg;
  /** Without the timeline's indent and dashed line (for a card). */
  bare?: boolean;
  nb: (id?: string) => NeighborhoodProperties | undefined;
  /** Transit legs: whether a real ride is still being looked up, or the lookup failed. */
  lookup?: ReadonlyMap<string, RideLookup>;
}) {
  // Only name the areas on the way that call for care; calm ones would repeat under every walk.
  const via = (leg.viaNeighborhoodIds ?? [])
    .map((id) => nb(id))
    .filter((p): p is NeighborhoodProperties => !!p && (p.cautionLevel === 'elevated' || p.cautionLevel === 'high' || p.visitorStatus === 'avoid' || p.visitorStatus === 'avoid-after-dark'));
  const isRide = leg.mode !== 'walk';
  const key = isRide && leg.points && leg.points.length > 1 ? transitKey(leg.points[0], leg.points[leg.points.length - 1]) : undefined;
  return (
    <View style={[styles.leg, bare && styles.legBare]}>
      {bare ? null : <View style={[styles.legLine, isRide ? (leg.ride ? styles.legLineRide : styles.legLineEstimate) : null]} />}
      <View style={{ flex: 1 }}>
        {leg.ride ? (
          <>
            <View style={styles.rideHead}>
              <Icon name={VEHICLE_ICON[leg.ride.vehicle]} size={16} color={RIDE_COLOR} />
              <Text style={[styles.rideTitle, { flex: 1 }]}>
                {leg.ride.change
                  ? `${segmentHead(leg.ride)}, then ${segmentHead(leg.ride.change.ride)}`
                  : `${segmentHead(leg.ride)}${leg.ride.towards ? ` towards ${leg.ride.towards}` : ''}`}
              </Text>
            </View>
            <Text style={styles.legSub}>
              {formatDuration(leg.durationMinutes)} door to door · {(leg.distanceMeters / 1000).toFixed(1)} km
            </Text>
            <RideSteps ride={leg.ride} />
            <MapsTransitLink leg={leg} live />
          </>
        ) : isRide ? (
          <>
            <View style={styles.rideHead}>
              <Icon name="car-taxi-front" size={16} color={colors.muted} />
              <Text style={[styles.rideTitle, { flex: 1 }]}>
              {leg.provider === 'osrm' ? 'Taxi' : 'Transit or taxi'} · about {formatDuration(leg.durationMinutes)} · {(leg.distanceMeters / 1000).toFixed(1)} km
              </Text>
            </View>
            <Text style={styles.legSub}>{estimateLine(leg, key ? lookup?.get(key) : undefined)}</Text>
            <MapsTransitLink leg={leg} live={false} />
          </>
        ) : (
          <Text style={styles.legText}>
            Walk {formatDuration(leg.durationMinutes)} · {(leg.distanceMeters / 1000).toFixed(1)} km
            {leg.provider === 'osrm' ? ' · via streets' : ''}
          </Text>
        )}
        {via.length ? (
          <View style={styles.viaRow}>
            <Text style={styles.legSub}>via </Text>
            {via.map((p) => {
              const c = cautionStyle(p);
              return (
                <View key={p.id} style={[styles.viaChip, { backgroundColor: c.bg }]} accessibilityLabel={`${p.name}, ${c.label}`}>
                  <View style={[styles.viaDot, { backgroundColor: c.dot }]} />
                  <Text style={[styles.legSub, { color: c.fg }]}>{p.name}</Text>
                </View>
              );
            })}
          </View>
        ) : null}
        {leg.note && !(isRide && !leg.ride) ? <Text style={[styles.legSub, leg.blocked ? { color: colors.nope } : null]}>{leg.note}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  orderLink: { color: colors.primary, fontWeight: '700', fontSize: 13 },
  leg: { flexDirection: 'row', paddingLeft: 54 },
  legBare: { paddingLeft: 0 },
  legLine: { width: 0, borderLeftWidth: 2, borderStyle: 'dashed', borderColor: colors.primary, opacity: 0.5, marginLeft: 31, marginRight: 17, minHeight: 34 },
  legLineRide: { width: 4, borderLeftWidth: 0, marginLeft: 30, marginRight: 16, backgroundColor: RIDE_COLOR, opacity: 1 },
  legLineEstimate: { borderColor: colors.muted },
  rideHead: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: 4 },
  rideTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  rideSteps: { marginTop: 4, marginBottom: 4, gap: 2 },
  rideStep: { color: colors.text, fontSize: 13 },
  rideStop: { fontWeight: '700' },
  legText: { color: colors.text, fontSize: 13, paddingVertical: 4 },
  legSub: { color: colors.muted, fontSize: 13 },
  viaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginBottom: 4 },
  viaChip: { flexDirection: 'row', alignItems: 'center', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, marginRight: 4, marginBottom: 2 },
  viaDot: { width: 6, height: 6, borderRadius: 3, marginRight: 4 },
});
