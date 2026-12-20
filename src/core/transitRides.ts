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
import { properName } from './properName';
import { neighborhoodsAlong, pathIsClear, ROUTING } from './routing';
import type { AreaGeometry, LatLng, NeighborhoodFeature, RideSegment, RouteLeg, TransitRide, TransitVehicle } from './types';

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
  /** Longest walk between two lines at a change. */
  transferRadiusM: 250,
  /** Extra minutes counted for a change (finding the platform, stairs). */
  transferPenaltyMin: 3,
  /** A ride with a change is only suggested if it beats the best direct line by this much. */
  preferDirectMin: 6,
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

/**
 * Overpass QL: the lines that stop near the start and the end, with their
 * stops (stop positions and platforms, including platforms mapped as areas).
 * `transfers: false` asks only for lines that serve both ends (a small answer);
 * `true` for every line near either end, to find a ride with one change.
 */
export function transitQuery(from: LatLng, to: LatLng, opts: { transfers?: boolean; radiusM?: number } = {}): string {
  const r = opts.radiusM ?? TRANSIT.searchRadiusM;
  const near = (p: LatLng, set: string) => {
    const around = `around:${r},${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;
    return (
      `(node(${around})[public_transport~"^(stop_position|platform)$"];` +
      `node(${around})[highway=bus_stop];` +
      `node(${around})[railway~"^(stop|halt|tram_stop|station)$"];` +
      `way(${around})[public_transport=platform];` +
      `way(${around})[railway=platform];)->.${set};`
    );
  };
  const routes = `[type=route][route~"^(${VEHICLES.join('|')})$"]`;
  return [
    '[out:json][timeout:25];',
    near(from, 'a'),
    near(to, 'b'),
    `(rel(bn.a)${routes};rel(bw.a)${routes};)->.ra;`,
    `(rel(bn.b)${routes};rel(bw.b)${routes};)->.rb;`,
    opts.transfers ? '(.ra;.rb;)->.r;' : 'rel.ra.rb->.r;',
    '.r out body;',
    'node(r.r);',
    'out body;',
    'way(r.r)[~"^(public_transport|railway)$"~"^platform$"];',
    'out tags center;',
  ].join('\n');
}

interface El {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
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

/** A line with its kind of vehicle, no icon: "Bus 15", "Underground: Jubilee line". */
export function segmentHead(seg: Pick<TransitRide, 'vehicle' | 'network' | 'line'>): string {
  const word = modeWord(seg);
  return seg.line.toLowerCase().includes(word.toLowerCase()) ? seg.line : `${word}: ${seg.line}`;
}

/**
 * One-line title for a ride: "🚌 Bus 15 towards Algés", "🚇 Underground: Jubilee line towards Stratford",
 * or with a change "🚇 Underground: Piccadilly line, then 🚇 Underground: Bakerloo line".
 * The kind of vehicle is always named, so a bare line name never leaves it unclear.
 */
export function rideTitle(ride: Pick<TransitRide, 'vehicle' | 'network' | 'line' | 'towards'> & { change?: TransitRide['change'] }): string {
  const icon = (v: TransitVehicle) => VEHICLE_INFO[v].icon;
  if (ride.change) {
    const b = ride.change.ride;
    return `${icon(ride.vehicle)} ${segmentHead(ride)}, then ${icon(b.vehicle)} ${segmentHead(b)}`;
  }
  return `${icon(ride.vehicle)} ${segmentHead(ride)}${ride.towards ? ` towards ${ride.towards}` : ''}`;
}

/**
 * A line's short label: "Bus 15", "Tram 28E", "Jubilee line", "Ligne 7", "4 Train".
 * Buses, trams and ferries go by their number; metros and trains by their own
 * short name when it has one ("Piccadilly line"), else by their number.
 */
export function lineLabel(tags: Record<string, string>, vehicle: TransitVehicle): string {
  const word = VEHICLE_INFO[vehicle].word;
  // Route names look like "Jubilee line: Stanmore → Stratford", "Bus 15: A => B",
  // "NYCS - 4 Train", "London Buses route 14 → Russell Square".
  let name = (tags.name ?? '').split(/:|→|=>|->|\(/)[0].trim();
  name = name.replace(/^.{1,12}\s-\s/, '').trim();
  const byNumber = vehicle === 'bus' || vehicle === 'trolleybus' || vehicle === 'tram' || vehicle === 'ferry';
  if (tags.ref && (byNumber || !name || name.length > 24)) return `${word} ${tags.ref}`;
  if (name && name.length <= 24) return properName(name);
  return tags.ref ? `${word} ${tags.ref}` : word;
}

interface Line {
  id: number;
  vehicle: TransitVehicle;
  tags: Record<string, string>;
  stops: Stop[];
  /** Distance along the line up to each stop, meters. */
  along: number[];
}

/** Pure: the lines in an Overpass answer, each with its stops in travel order. */
function parseLines(elements: El[]): { lines: Line[]; named: { at: LatLng; name: string }[] } {
  const where = new Map<string, { at: LatLng; name?: string }>();
  const named: { at: LatLng; name: string }[] = [];
  for (const e of elements) {
    const c = e.type === 'node' ? (e.lat !== undefined ? { lat: e.lat, lng: e.lon! } : undefined) : e.center ? { lat: e.center.lat, lng: e.center.lon } : undefined;
    if (!c || e.type === 'relation') continue;
    const name = properName(e.tags?.name);
    where.set(`${e.type}/${e.id}`, { at: c, name });
    if (name) named.push({ at: c, name });
  }
  const lines: Line[] = [];
  for (const r of elements) {
    if (r.type !== 'relation' || !r.tags || !r.members) continue;
    const vehicle = r.tags.route as TransitVehicle;
    if (!VEHICLES.includes(vehicle)) continue;
    // PTv2 lists a stop position ("stop") and a platform per stop; use the stop
    // positions, else the platforms (nodes or areas), else untagged members (old PTv1 lines).
    const ordered = (role: RegExp): Stop[] =>
      r.members!
        .filter((m) => (m.type === 'node' || m.type === 'way') && role.test(m.role))
        .map((m) => ({ ref: m.ref, w: where.get(`${m.type}/${m.ref}`) }))
        .filter((x): x is { ref: number; w: { at: LatLng; name?: string } } => !!x.w)
        .map((x) => ({ id: x.ref, at: x.w.at, name: x.w.name }));
    let stops = ordered(/^stop/);
    if (stops.length < 2) stops = ordered(/^platform/);
    if (stops.length < 2) stops = ordered(/^$/).filter((st) => r.members!.some((m) => m.type === 'node' && m.ref === st.id));
    if (stops.length < 2) continue;
    const along = [0];
    for (let i = 1; i < stops.length; i++) along.push(along[i - 1] + haversineMeters(stops[i - 1].at, stops[i].at));
    lines.push({ id: r.id, vehicle, tags: r.tags, stops, along });
  }
  return { lines, named };
}

const rideMinutesOf = (line: Line, i: number, j: number) =>
  ((line.along[j] - line.along[i]) * TRANSIT.rideDetour) / ((TRANSIT.kmh[line.vehicle] * 1000) / 60);

function segment(line: Line, i: number, j: number, named: { at: LatLng; name: string }[]): RideSegment {
  return {
    vehicle: line.vehicle,
    line: lineLabel(line.tags, line.vehicle),
    network: line.tags.network,
    towards: line.tags.to,
    board: line.stops[i].at,
    boardName: line.stops[i].name ?? nearestName(line.stops[i].at, named) ?? 'the stop',
    alight: line.stops[j].at,
    alightName: line.stops[j].name ?? nearestName(line.stops[j].at, named) ?? 'the stop',
    stopCount: j - i,
    waitMinutes: TRANSIT.waitMin[line.vehicle],
    rideMinutes: Math.max(1, Math.round(rideMinutesOf(line, i, j))),
    linePath: line.stops.slice(i, j + 1).map((st) => st.at),
    osmRelation: line.id,
  };
}

/**
 * Pure: the quickest ride from `from` to `to` among the lines in an Overpass
 * answer: a direct line, or (if the answer has the lines near each end) two
 * lines with a short walk between them. A change has to save at least
 * TRANSIT.preferDirectMin over the best direct line. Undefined if nothing
 * beats walking.
 */
export function pickRide(elements: El[], from: LatLng, to: LatLng, radiusM = TRANSIT.searchRadiusM): TransitRide | undefined {
  const { lines, named } = parseLines(elements);
  const walkOnly = walkMin(haversineMeters(from, to));
  const dFrom = lines.map((l) => l.stops.map((st) => haversineMeters(from, st.at)));
  const dTo = lines.map((l) => l.stops.map((st) => haversineMeters(st.at, to)));

  // Direct rides.
  let direct: { total: number; l: number; i: number; j: number } | undefined;
  lines.forEach((line, l) => {
    const wait = TRANSIT.waitMin[line.vehicle];
    for (let i = 0; i < line.stops.length - 1; i++) {
      if (dFrom[l][i] > radiusM) continue;
      for (let j = i + 1; j < line.stops.length; j++) {
        if (dTo[l][j] > radiusM) continue;
        const total = walkMin(dFrom[l][i]) + wait + rideMinutesOf(line, i, j) + walkMin(dTo[l][j]);
        if (!direct || total < direct.total) direct = { total, l, i, j };
      }
    }
  });

  // One change: best way onto each stop of each line from the start, and best way from each stop to the end.
  type Reach = { cost: number; at: number };
  const onFrom: (Reach | undefined)[][] = lines.map((line, l) => {
    const out: (Reach | undefined)[] = [];
    let best: Reach | undefined;
    for (let k = 0; k < line.stops.length; k++) {
      // Riding on from the best boarding stop so far, or boarding here.
      out.push(best && k > best.at ? { cost: best.cost + rideMinutesOf(line, best.at, k), at: best.at } : undefined);
      if (dFrom[l][k] <= radiusM) {
        const here = walkMin(dFrom[l][k]);
        if (!best || here < best.cost + rideMinutesOf(line, best.at, k)) best = { cost: here, at: k };
      }
    }
    return out;
  });
  const toEnd: (Reach | undefined)[][] = lines.map((line, l) => {
    const out: (Reach | undefined)[] = new Array(line.stops.length).fill(undefined);
    let best: Reach | undefined;
    for (let k = line.stops.length - 1; k >= 0; k--) {
      out[k] = best && k < best.at ? { cost: best.cost + rideMinutesOf(line, k, best.at), at: best.at } : undefined;
      if (dTo[l][k] <= radiusM) {
        const here = walkMin(dTo[l][k]);
        if (!best || here < best.cost + rideMinutesOf(line, k, best.at)) best = { cost: here, at: k };
      }
    }
    return out;
  });
  // Stops where the second line can be boarded, in a ~300 m grid for quick lookups.
  const cell = (p: LatLng) => `${Math.floor(p.lat / 0.003)},${Math.floor(p.lng / 0.003)}`;
  const grid = new Map<string, { l: number; m: number }[]>();
  lines.forEach((line, l) =>
    line.stops.forEach((st, m) => {
      if (!toEnd[l][m]) return;
      const key = cell(st.at);
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key)!.push({ l, m });
    }),
  );
  let change: { total: number; l1: number; i: number; k: number; l2: number; m: number; j: number; walk: number } | undefined;
  lines.forEach((line, l1) => {
    line.stops.forEach((st, k) => {
      const a = onFrom[l1][k];
      if (!a) return;
      const [cy, cx] = cell(st.at).split(',').map(Number);
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++)
          for (const { l, m } of grid.get(`${cy + dy},${cx + dx}`) ?? []) {
            // Not the same line (or the same line's other direction or variant).
            if (l === l1 || (line.tags.ref && lines[l].tags.ref === line.tags.ref && lines[l].vehicle === line.vehicle)) continue;
            const d = haversineMeters(st.at, lines[l].stops[m].at);
            if (d > TRANSIT.transferRadiusM) continue;
            const b = toEnd[l][m]!;
            const walk = walkMin(d);
            const total =
              a.cost + TRANSIT.waitMin[line.vehicle] + walk + TRANSIT.transferPenaltyMin + TRANSIT.waitMin[lines[l].vehicle] + b.cost;
            if (!change || total < change.total) change = { total, l1, i: a.at, k, l2: l, m, j: b.at, walk };
          }
    });
  });

  const useChange = change && (!direct || change.total + TRANSIT.preferDirectMin < direct.total);
  if (useChange && change && change.total < walkOnly) {
    const first = segment(lines[change.l1], change.i, change.k, named);
    const second = segment(lines[change.l2], change.m, change.j, named);
    const dIn = dFrom[change.l1][change.i];
    const dOut = dTo[change.l2][change.j];
    const rideM =
      (lines[change.l1].along[change.k] - lines[change.l1].along[change.i] + lines[change.l2].along[change.j] - lines[change.l2].along[change.m]) *
      TRANSIT.rideDetour;
    return {
      ...first,
      walkToMinutes: Math.max(1, Math.round(walkMin(dIn))),
      walkFromMinutes: Math.max(1, Math.round(walkMin(dOut))),
      totalMinutes: change.total,
      rideMeters: Math.round(rideM),
      walkMeters: Math.round((dIn + dOut) * ROUTING.detourFactor),
      path: [from, ...first.linePath!, ...second.linePath!, to],
      change: { walkMinutes: Math.max(1, Math.round(change.walk)), ride: second },
    };
  }
  // A ride slower than just walking isn't worth suggesting.
  if (!direct || direct.total >= walkOnly) return undefined;
  const line = lines[direct.l];
  const seg = segment(line, direct.i, direct.j, named);
  const dIn = dFrom[direct.l][direct.i];
  const dOut = dTo[direct.l][direct.j];
  return {
    ...seg,
    walkToMinutes: Math.max(1, Math.round(walkMin(dIn))),
    walkFromMinutes: Math.max(1, Math.round(walkMin(dOut))),
    totalMinutes: direct.total,
    rideMeters: Math.round((line.along[direct.j] - line.along[direct.i]) * TRANSIT.rideDetour),
    walkMeters: Math.round((dIn + dOut) * ROUTING.detourFactor),
    path: [from, ...seg.linePath!, to],
  };
}

/** A stop position often has no name; its platform or station nearby does. */
function nearestName(at: LatLng, named: { at: LatLng; name: string }[]): string | undefined {
  let bestName: string | undefined;
  let bestD = 80;
  for (const n of named) {
    const d = haversineMeters(at, n.at);
    if (d < bestD) [bestD, bestName] = [d, n.name];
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
  if (ride === null) return { ...leg, note: leg.note ?? 'No line found nearby in OpenStreetMap (direct or with one change), so this time is a rough estimate. Google Maps below has the real route, or take a taxi.' };
  const from = leg.points[0];
  const to = leg.points[leg.points.length - 1];
  const relevant = avoid.filter((g) => !pointInArea(from, g) && !pointInArea(to, g));
  const walks: LatLng[][] = [
    [from, ride.board],
    ride.change ? [ride.alight, ride.change.ride.board] : [],
    [ride.change?.ride.alight ?? ride.alight, to],
  ].filter((w) => w.length);
  if (relevant.length && !walks.every((w) => pathIsClear(w, relevant))) {
    return { ...leg, note: 'The walk to the nearest line crosses a flagged area, so this time is a rough estimate. Consider a taxi.' };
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
