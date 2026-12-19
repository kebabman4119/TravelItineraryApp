/**
 * Real transit rides from OpenStreetMap: the stops near both ends of a leg
 * and the lines (route relations) that serve both, in the right direction.
 * Works in any city that mapped its public transport in OSM, with no key.
 *
 * OSM has stops and lines but no timetables, so ride and wait times are
 * estimates by vehicle type (TRANSIT below) and are labelled "about".
 * Only direct rides (no change of line) are found; anything else keeps the
 * plain transit/taxi estimate.
 *
 * Pure: the network part lives in services/transitRides.ts.
 */
import { haversineMeters, pointInArea } from './geo';
import { neighborhoodsAlong, pathIsClear, ROUTING } from './routing';
import type { AreaGeometry, LatLng, NeighborhoodFeature, RouteLeg, TransitRide, TransitVehicle } from './types';

export const TRANSIT = {
  /** How far from each end to look for stops (a walk of about 8 minutes). */
  searchRadiusM: 650,
  /** Average speed including stops, km/h. */
  kmh: {
    subway: 32,
    light_rail: 26,
    train: 45,
    monorail: 25,
    tram: 15,
    bus: 13,
    trolleybus: 13,
    ferry: 18,
  } as Record<TransitVehicle, number>,
  /** Rough wait for the next vehicle (about half a daytime gap between them), minutes. */
  waitMin: {
    subway: 4,
    light_rail: 5,
    train: 10,
    monorail: 5,
    tram: 5,
    bus: 7,
    trolleybus: 7,
    ferry: 12,
  } as Record<TransitVehicle, number>,
  /** Tracks and roads aren't straight. */
  rideDetour: 1.2,
};

const VEHICLES = Object.keys(TRANSIT.kmh) as TransitVehicle[];

/** Cache key for a ride between two points, at about 10 m precision. */
export function transitKey(from: LatLng, to: LatLng): string {
  const f = (p: LatLng) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;
  return `${f(from)}>${f(to)}`;
}

/** Transit legs that could get a real ride and don't have one (or a "none found") yet. */
export function legsNeedingRides(legs: RouteLeg[], have: ReadonlyMap<string, TransitRide | null>): { key: string; from: LatLng; to: LatLng }[] {
  const out = new Map<string, { key: string; from: LatLng; to: LatLng }>();
  for (const l of legs) {
    if (l.mode !== 'transit' || l.ride || !l.points || l.points.length < 2) continue;
    const from = l.points[0];
    const to = l.points[l.points.length - 1];
    const key = transitKey(from, to);
    if (!have.has(key)) out.set(key, { key, from, to });
  }
  return [...out.values()];
}

/** Overpass QL: lines that stop near both points, their member stops, and nothing else. */
export function transitQuery(from: LatLng, to: LatLng, radiusM = TRANSIT.searchRadiusM): string {
  const near = (p: LatLng, set: string) =>
    `(node(around:${radiusM},${p.lat.toFixed(6)},${p.lng.toFixed(6)})[public_transport~"^(stop_position|platform)$"];` +
    `node(around:${radiusM},${p.lat.toFixed(6)},${p.lng.toFixed(6)})[highway=bus_stop];` +
    `node(around:${radiusM},${p.lat.toFixed(6)},${p.lng.toFixed(6)})[railway~"^(stop|halt|tram_stop|station)$"];)->.${set};`;
  const routes = `[type=route][route~"^(${VEHICLES.join('|')})$"]`;
  return [
    '[out:json][timeout:25];',
    near(from, 'a'),
    near(to, 'b'),
    `rel(bn.a)${routes}->.ra;`,
    `rel(bn.b)${routes}->.rb;`,
    'rel.ra.rb->.r;',
    '.r out body;',
    'node(r.r);',
    'out body;',
  ].join('\n');
}

interface El {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  tags?: Record<string, string>;
  members?: { type: string; ref: number; role: string }[];
}

interface Stop {
  id: number;
  at: LatLng;
  name?: string;
}

const walkMin = (m: number) => ((m * ROUTING.detourFactor) / 1000 / ROUTING.walkKmh) * 60;

/** How each kind of vehicle is shown. */
export const VEHICLE_INFO: Record<TransitVehicle, { word: string; icon: string }> = {
  subway: { word: 'Metro', icon: '🚇' },
  light_rail: { word: 'Light rail', icon: '🚈' },
  train: { word: 'Train', icon: '🚆' },
  monorail: { word: 'Monorail', icon: '🚝' },
  tram: { word: 'Tram', icon: '🚊' },
  bus: { word: 'Bus', icon: '🚌' },
  trolleybus: { word: 'Trolleybus', icon: '🚎' },
  ferry: { word: 'Ferry', icon: '⛴️' },
};

/** The kind of ride in words: "Bus", "Tram", or the local name for the metro ("Underground", "U-Bahn") when the network says so. */
export function modeWord(ride: Pick<TransitRide, 'vehicle' | 'network'>): string {
  if (ride.vehicle === 'subway' && ride.network) {
    const m = /\b(Underground|U-Bahn|Subway|Metro|Métro|Metropolitano|Tube)\b/i.exec(ride.network);
    if (m) return m[1].charAt(0).toUpperCase() + m[1].slice(1);
  }
  return VEHICLE_INFO[ride.vehicle].word;
}

/**
 * One-line title for a ride: "🚌 Bus 15 towards Algés", "🚇 Underground: Jubilee line towards Stratford".
 * The kind of vehicle is always named, so a bare line name never leaves it unclear.
 */
export function rideTitle(ride: Pick<TransitRide, 'vehicle' | 'network' | 'line' | 'towards'>): string {
  const word = modeWord(ride);
  const head = ride.line.toLowerCase().includes(word.toLowerCase()) ? ride.line : `${word}: ${ride.line}`;
  return `${VEHICLE_INFO[ride.vehicle].icon} ${head}${ride.towards ? ` towards ${ride.towards}` : ''}`;
}

/** A line's short label: "Bus 15", "Jubilee line", "Tram 28E". */
export function lineLabel(tags: Record<string, string>, vehicle: TransitVehicle): string {
  const word = VEHICLE_INFO[vehicle].word;
  // Route names are usually "Jubilee line: Stanmore → Stratford" or "Bus 15: A => B".
  const name = tags.name?.split(/[:(]/)[0].trim();
  if (tags.ref && !(name && name.includes(tags.ref))) return `${word} ${tags.ref}`;
  return name || (tags.ref ? `${word} ${tags.ref}` : word);
}

/**
 * Pure: the quickest direct ride from `from` to `to` among the lines in an
 * Overpass answer, or undefined if no line goes from a stop near `from` to a
 * later stop near `to`.
 */
export function pickRide(elements: El[], from: LatLng, to: LatLng, radiusM = TRANSIT.searchRadiusM): TransitRide | undefined {
  const nodes = new Map<number, El>();
  for (const e of elements) if (e.type === 'node' && e.lat !== undefined && e.lon !== undefined) nodes.set(e.id, e);
  const walkOnly = walkMin(haversineMeters(from, to));
  let best: TransitRide | undefined;

  for (const r of elements) {
    if (r.type !== 'relation' || !r.tags || !r.members) continue;
    const vehicle = r.tags.route as TransitVehicle;
    if (!VEHICLES.includes(vehicle)) continue;
    // Stops in travel order. PTv2 lists a stop position ("stop") and a platform
    // per stop; use the stop positions, or the platforms if a line has none.
    const ordered = (role: RegExp) =>
      r.members!
        .filter((m) => m.type === 'node' && role.test(m.role))
        .map((m) => nodes.get(m.ref))
        .filter((n): n is El => !!n)
        .map((n): Stop => ({ id: n.id, at: { lat: n.lat!, lng: n.lon! }, name: n.tags?.name }));
    let stops = ordered(/^stop/);
    if (stops.length < 2) stops = ordered(/^platform/);
    if (stops.length < 2) stops = ordered(/^$/);
    if (stops.length < 2) continue;

    // Distance along the line up to each stop.
    const along = [0];
    for (let i = 1; i < stops.length; i++) along.push(along[i - 1] + haversineMeters(stops[i - 1].at, stops[i].at));

    const wait = TRANSIT.waitMin[vehicle];
    const speed = (TRANSIT.kmh[vehicle] * 1000) / 60; // m per minute
    for (let i = 0; i < stops.length - 1; i++) {
      const dIn = haversineMeters(from, stops[i].at);
      if (dIn > radiusM) continue;
      for (let j = i + 1; j < stops.length; j++) {
        const dOut = haversineMeters(stops[j].at, to);
        if (dOut > radiusM) continue;
        const rideM = (along[j] - along[i]) * TRANSIT.rideDetour;
        const walkTo = walkMin(dIn);
        const walkFrom = walkMin(dOut);
        const rideMin = rideM / speed;
        const total = walkTo + wait + rideMin + walkFrom;
        if (best && total >= best.totalMinutes) continue;
        best = {
          vehicle,
          line: lineLabel(r.tags, vehicle),
          network: r.tags.network,
          towards: r.tags.to,
          board: stops[i].at,
          boardName: stops[i].name ?? nearestName(stops, i, nodes) ?? 'the stop',
          alight: stops[j].at,
          alightName: stops[j].name ?? nearestName(stops, j, nodes) ?? 'the stop',
          stopCount: j - i,
          walkToMinutes: Math.max(1, Math.round(walkTo)),
          waitMinutes: wait,
          rideMinutes: Math.max(1, Math.round(rideMin)),
          walkFromMinutes: Math.max(1, Math.round(walkFrom)),
          totalMinutes: total,
          rideMeters: Math.round(rideM),
          walkMeters: Math.round((dIn + dOut) * ROUTING.detourFactor),
          path: [from, ...stops.slice(i, j + 1).map((s) => s.at), to],
          osmRelation: r.id,
        };
      }
    }
  }
  // A ride slower than just walking isn't worth suggesting.
  if (!best || best.totalMinutes >= walkOnly) return undefined;
  return best;
}

/** A stop position often has no name; its platform or station nearby does. */
function nearestName(stops: Stop[], i: number, nodes: Map<number, El>): string | undefined {
  let bestName: string | undefined;
  let bestD = 80;
  for (const n of nodes.values()) {
    if (!n.tags?.name) continue;
    const d = haversineMeters(stops[i].at, { lat: n.lat!, lng: n.lon! });
    if (d < bestD) [bestD, bestName] = [d, n.tags.name];
  }
  return bestName;
}

/**
 * Lay a real ride over an estimated transit leg. The walks to and from the
 * stops must stay out of flagged areas; if they don't, the estimate stays.
 * `null` means "looked, no direct line": the leg keeps its estimate and says so.
 */
export function applyTransitRide(
  leg: RouteLeg,
  ride: TransitRide | null | undefined,
  avoid: AreaGeometry[],
  neighborhoods: NeighborhoodFeature[],
): RouteLeg {
  if (ride === undefined || leg.mode !== 'transit' || leg.blocked || !leg.points) return leg;
  if (ride === null) return { ...leg, note: leg.note ?? 'No direct line found nearby in OpenStreetMap, so this is a transit/taxi estimate' };
  const from = leg.points[0];
  const to = leg.points[leg.points.length - 1];
  const relevant = avoid.filter((g) => !pointInArea(from, g) && !pointInArea(to, g));
  const walks: LatLng[][] = [
    [from, ride.board],
    [ride.alight, to],
  ];
  if (relevant.length && !walks.every((w) => pathIsClear(w, relevant))) {
    return { ...leg, note: 'The walk to the nearest line crosses a flagged area, so this keeps the transit/taxi estimate' };
  }
  return {
    ...leg,
    provider: 'osm-transit',
    distanceMeters: ride.rideMeters + ride.walkMeters,
    durationMinutes: Math.max(1, Math.ceil(ride.totalMinutes)),
    geometry: ride.path,
    ride,
    viaNeighborhoodIds: neighborhoodsAlong(ride.path, neighborhoods),
    note: undefined,
  };
}
