/**
 * A planned day packed into a link, so anyone can open it with no sign-in and
 * no server: the whole day rides in the link's #fragment, which browsers never
 * send to a server. Pure functions; the screen is app/shared.tsx.
 *
 * Kept out on purpose: money (who owes whom), reservation confirmation codes,
 * checklists, and anything about the people on the trip.
 */
import { endPointOf } from './endPoint';
import type { MapData, MapPoint } from './mapHtml';
import { modeWord, segmentHead } from './transitRides';
import { CATEGORIES, type Attraction, type Category, type Itinerary, type LatLng, type RideSegment, type RouteLeg, type TransitRide, type TransitVehicle } from './types';
import type { TripExtras } from './tripExtras';

export const SHARED_VERSION = 1;
/** The route the app opens a shared day on. */
export const SHARED_PATH = '/shared';

export type SharedLeg =
  | { kind: 'walk'; minutes: number; meters: number; street?: boolean; path?: LatLng[] }
  | { kind: 'ride'; minutes: number; meters: number; vehicle: TransitVehicle; title: string; steps: string[]; path?: LatLng[] }
  | { kind: 'taxi'; minutes: number; meters: number; road?: boolean; path?: LatLng[] };

export interface SharedStop {
  name: string;
  category?: Category;
  at: LatLng;
  arrive: string;
  depart: string;
  /** Minutes at the place. */
  stay: number;
  /** Minutes waiting for it to open. */
  wait?: number;
  meal?: boolean;
  photo?: string;
  note?: string;
  legIn: SharedLeg;
}

export interface SharedDay {
  city: string;
  date: string;
  startTime: string;
  endsAt: string;
  start: { name: string; at: LatLng };
  stops: SharedStop[];
  /** Back to the start or a deadline's return point. */
  end?: { name: string; at: LatLng; leg: SharedLeg; isStart: boolean };
  reservations: { time: string; title: string; minutes: number }[];
}

// ---------- Building one from a plan ----------

/** Drops points closer than ~tolerance (in degrees) to the line between their neighbours (Douglas-Peucker). */
export function simplify(path: LatLng[], tolerance = 0.00015): LatLng[] {
  if (path.length <= 2) return path;
  const keep = new Array<boolean>(path.length).fill(false);
  keep[0] = keep[path.length - 1] = true;
  const stack: [number, number][] = [[0, path.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let far = -1;
    let farD = tolerance;
    for (let i = a + 1; i < b; i++) {
      const d = segDist(path[i], path[a], path[b]);
      if (d > farD) {
        far = i;
        farD = d;
      }
    }
    if (far > 0) {
      keep[far] = true;
      stack.push([a, far], [far, b]);
    }
  }
  return path.filter((_, i) => keep[i]);
}

function segDist(p: LatLng, a: LatLng, b: LatLng): number {
  const k = Math.cos((a.lat * Math.PI) / 180);
  const [px, py, ax, ay, bx, by] = [p.lng * k, p.lat, a.lng * k, a.lat, b.lng * k, b.lat];
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function takeWhat(seg: RideSegment): string {
  const word = modeWord(seg);
  if (seg.line.startsWith(`${word} `)) return `${word.toLowerCase()} ${seg.line.slice(word.length + 1)}`;
  return `the ${seg.line} (${word})`;
}

/** The same steps the plan screen lists under a ride, as plain text. */
export function rideSteps(ride: TransitRide): string[] {
  const take = (seg: RideSegment) =>
    `Take ${takeWhat(seg)}${seg.towards ? ` towards ${seg.towards}` : ''} for ${seg.stopCount} stop${seg.stopCount > 1 ? 's' : ''} (about ${seg.rideMinutes} min)`;
  const second = ride.change?.ride;
  const steps = [`Walk ${ride.walkToMinutes} min to ${ride.boardName}`, take(ride)];
  if (second) {
    steps.push(`Get off at ${ride.alightName} and change${ride.change!.walkMinutes > 1 ? ` (walk ${ride.change!.walkMinutes} min to ${second.boardName})` : ''}`, take(second));
  }
  steps.push(`Get off at ${(second ?? ride).alightName}, walk ${ride.walkFromMinutes} min`);
  return steps;
}

function sharedLeg(leg: RouteLeg, from: LatLng, to: LatLng): SharedLeg {
  const base = { minutes: leg.durationMinutes, meters: Math.round(leg.distanceMeters) };
  const r = leg.ride;
  if (r) {
    const segs: RideSegment[] = r.change ? [r, r.change.ride] : [r];
    const line = segs.flatMap((s) => [s.board, ...(s.linePath ?? []), s.alight]);
    return {
      kind: 'ride',
      ...base,
      vehicle: r.vehicle,
      title: r.change ? `${segmentHead(r)}, then ${segmentHead(r.change.ride)}` : `${segmentHead(r)}${r.towards ? ` towards ${r.towards}` : ''}`,
      steps: rideSteps(r),
      path: simplify(line),
    };
  }
  const path = leg.geometry ? simplify(leg.geometry) : leg.waypoints?.length ? [from, ...leg.waypoints, to] : undefined;
  if (leg.mode === 'walk') return { kind: 'walk', ...base, ...(leg.provider === 'osrm' ? { street: true } : {}), ...(path ? { path } : {}) };
  return { kind: 'taxi', ...base, ...(leg.provider === 'osrm' && leg.geometry ? { road: true } : {}), ...(path ? { path } : {}) };
}

const NOTE_MAX = 280;

export function sharedDayFromPlan(plan: Itinerary, byId: ReadonlyMap<string, Attraction>, cityName: string, extras?: Pick<TripExtras, 'notes' | 'reservations'>): SharedDay {
  const s = plan.settings;
  let prev = s.startPoint;
  const stops: SharedStop[] = [];
  for (const st of plan.stops) {
    const a = byId.get(st.attractionId);
    if (!a) continue;
    const text = extras?.notes[st.attractionId]?.text.trim();
    stops.push({
      name: a.name,
      category: a.categories[0],
      at: a.location,
      arrive: st.arrive,
      depart: st.depart,
      stay: st.visitMinutes,
      ...(st.waitMinutes > 0 ? { wait: st.waitMinutes } : {}),
      ...(st.isMealStop ? { meal: true } : {}),
      ...(a.photoUrl && /^https:\/\//.test(a.photoUrl) ? { photo: a.photoUrl } : {}),
      ...(text ? { note: text.length > NOTE_MAX ? `${text.slice(0, NOTE_MAX - 1)}…` : text } : {}),
      legIn: sharedLeg(st.legIn, prev, a.location),
    });
    prev = a.location;
  }
  const end = endPointOf(s);
  return {
    city: cityName,
    date: s.date,
    startTime: s.startTime,
    endsAt: plan.endsAt,
    start: { name: s.startPointName, at: s.startPoint },
    stops,
    ...(plan.returnLeg && end
      ? { end: { name: end.name, at: end.location, leg: sharedLeg(plan.returnLeg, prev, end.location), isStart: end.kind === 'start' } }
      : {}),
    reservations: (extras?.reservations ?? []).map((r) => ({ time: r.time, title: r.title, minutes: r.durationMinutes })),
  };
}

// ---------- Packing into a link ----------
// Short keys keep links short. Coordinates are rounded to ~1 m and paths use
// Google's polyline encoding. Then UTF-8, then base64url.

const r5 = (n: number) => Math.round(n * 1e5) / 1e5;
const pt = (p: LatLng) => [r5(p.lat), r5(p.lng)];

/** Google's encoded polyline format (precision 5). */
export function encodePath(path: LatLng[]): string {
  let out = '';
  let plat = 0;
  let plng = 0;
  const enc = (v: number) => {
    let n = v < 0 ? ~(v << 1) : v << 1;
    while (n >= 0x20) {
      out += String.fromCharCode((0x20 | (n & 0x1f)) + 63);
      n >>= 5;
    }
    out += String.fromCharCode(n + 63);
  };
  for (const p of path) {
    const lat = Math.round(p.lat * 1e5);
    const lng = Math.round(p.lng * 1e5);
    enc(lat - plat);
    enc(lng - plng);
    plat = lat;
    plng = lng;
  }
  return out;
}

export function decodePath(s: string): LatLng[] {
  const out: LatLng[] = [];
  let i = 0;
  let lat = 0;
  let lng = 0;
  const dec = () => {
    let shift = 0;
    let result = 0;
    let b: number;
    do {
      if (i >= s.length) throw new Error('bad path');
      b = s.charCodeAt(i++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20 && shift < 35);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };
  while (i < s.length && out.length < 5000) {
    lat += dec();
    lng += dec();
    out.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return out;
}

const PHOTO_PREFIX = 'https://upload.wikimedia.org/wikipedia/commons/';

function packLeg(l: SharedLeg): unknown[] {
  const path = l.path && l.path.length > 1 ? encodePath(l.path) : '';
  if (l.kind === 'walk') return ['w', l.minutes, l.meters, path, l.street ? 1 : 0];
  if (l.kind === 'taxi') return ['t', l.minutes, l.meters, path, l.road ? 1 : 0];
  return ['r', l.minutes, l.meters, path, l.vehicle, l.title, l.steps];
}

/** The day as a compact string safe for a URL fragment. */
export function encodeSharedDay(day: SharedDay): string {
  const packed = [
    SHARED_VERSION,
    day.city,
    day.date,
    day.startTime,
    day.endsAt,
    [day.start.name, ...pt(day.start.at)],
    day.stops.map((s) => [
      s.name,
      s.category ?? '',
      ...pt(s.at),
      s.arrive,
      s.depart,
      s.stay,
      s.wait ?? 0,
      s.meal ? 1 : 0,
      s.photo ? (s.photo.startsWith(PHOTO_PREFIX) ? `~${s.photo.slice(PHOTO_PREFIX.length)}` : s.photo) : '',
      s.note ?? '',
      packLeg(s.legIn),
    ]),
    day.end ? [day.end.name, ...pt(day.end.at), packLeg(day.end.leg), day.end.isStart ? 1 : 0] : 0,
    day.reservations.map((r) => [r.time, r.title, r.minutes]),
  ];
  return toBase64Url(utf8Encode(JSON.stringify(packed)));
}

// Everything below reads a link someone else made: check every field, cap every length.
const MAX_ENCODED = 60_000;
const str = (v: unknown, max = 200): string => {
  if (typeof v !== 'string') throw new Error('bad text');
  return v.slice(0, max);
};
const num = (v: unknown, min = 0, max = 1e7): number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error('bad number');
  return Math.min(max, Math.max(min, v));
};
const time = (v: unknown): string => {
  const t = str(v, 5);
  if (!/^\d{2}:\d{2}$/.test(t)) throw new Error('bad time');
  return t;
};
const latLng = (lat: unknown, lng: unknown): LatLng => ({ lat: num(lat, -90, 90), lng: num(lng, -180, 180) });
const arr = (v: unknown, max: number): unknown[] => {
  if (!Array.isArray(v)) throw new Error('bad list');
  return v.slice(0, max);
};
const VEHICLES: TransitVehicle[] = ['subway', 'light_rail', 'train', 'monorail', 'tram', 'bus', 'trolleybus', 'ferry'];
const CATEGORY_SET = new Set<string>(CATEGORIES);

function unpackLeg(v: unknown): SharedLeg {
  const a = arr(v, 8);
  const minutes = num(a[1], 0, 1440);
  const meters = num(a[2], 0, 500_000);
  const p = a[3] ? decodePath(str(a[3], 20_000)) : [];
  const path = p.length > 1 ? { path: p } : {};
  if (a[0] === 'w') return { kind: 'walk', minutes, meters, ...(a[4] ? { street: true } : {}), ...path };
  if (a[0] === 't') return { kind: 'taxi', minutes, meters, ...(a[4] ? { road: true } : {}), ...path };
  if (a[0] === 'r') {
    const vehicle = VEHICLES.includes(a[4] as TransitVehicle) ? (a[4] as TransitVehicle) : 'bus';
    return { kind: 'ride', minutes, meters, vehicle, title: str(a[5]), steps: arr(a[6], 6).map((x) => str(x, 240)), ...path };
  }
  throw new Error('bad leg');
}

/** Reads a shared day, or undefined if the link is broken, cut short or not one of ours. */
export function decodeSharedDay(encoded: string): SharedDay | undefined {
  try {
    if (!encoded || encoded.length > MAX_ENCODED) return undefined;
    const a = arr(JSON.parse(utf8Decode(fromBase64Url(encoded))), 10);
    if (a[0] !== SHARED_VERSION) return undefined;
    const start = arr(a[5], 3);
    const stops = arr(a[6], 40).map((v): SharedStop => {
      const s = arr(v, 12);
      const photo = s[9] ? str(s[9], 600) : '';
      const photoUrl = photo.startsWith('~') ? PHOTO_PREFIX + photo.slice(1) : photo;
      const note = s[10] ? str(s[10], NOTE_MAX) : '';
      const cat = str(s[1], 30);
      return {
        name: str(s[0]),
        ...(CATEGORY_SET.has(cat) ? { category: cat as Category } : {}),
        at: latLng(s[2], s[3]),
        arrive: time(s[4]),
        depart: time(s[5]),
        stay: num(s[6], 0, 1440),
        ...(num(s[7], 0, 1440) > 0 ? { wait: num(s[7], 0, 1440) } : {}),
        ...(s[8] ? { meal: true } : {}),
        // Only https pictures; anything else is dropped.
        ...(/^https:\/\/[^\s"'<>]+$/.test(photoUrl) ? { photo: photoUrl } : {}),
        ...(note ? { note } : {}),
        legIn: unpackLeg(s[11]),
      };
    });
    let end: SharedDay['end'];
    if (a[7]) {
      const e = arr(a[7], 5);
      end = { name: str(e[0]), at: latLng(e[1], e[2]), leg: unpackLeg(e[3]), isStart: !!e[4] };
    }
    return {
      city: str(a[1], 120),
      date: (() => {
        const d = str(a[2], 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error('bad date');
        return d;
      })(),
      startTime: time(a[3]),
      endsAt: time(a[4]),
      start: { name: str(start[0]), at: latLng(start[1], start[2]) },
      stops,
      ...(end ? { end } : {}),
      reservations: arr(a[8] ?? [], 20).map((v) => {
        const r = arr(v, 3);
        return { time: time(r[0]), title: str(r[1]), minutes: num(r[2], 0, 1440) };
      }),
    };
  } catch {
    return undefined;
  }
}

/** The link to send. `base` is where the app is served, e.g. https://wayside.example. */
export function sharedDayUrl(base: string, day: SharedDay): string {
  return `${base.replace(/\/+$/, '')}${SHARED_PATH}#d=${encodeSharedDay(day)}`;
}

/** Pulls the packed day out of a link's fragment or query ("#d=…" or "?d=…"). */
export function sharedPayloadFrom(hashOrSearch: string): string | undefined {
  const m = /[#?&]d=([A-Za-z0-9_-]+)/.exec(hashOrSearch);
  return m?.[1];
}

// ---------- The map for a shared day ----------

export function sharedMapData(day: SharedDay): MapData {
  const points: MapPoint[] = [{ label: 'S', name: day.start.name, time: day.startTime, location: day.start.at, kind: 'start' }];
  const legs: MapData['legs'] = [];
  let prev = day.start.at;
  const addLeg = (l: SharedLeg, to: LatLng) => {
    if (l.kind === 'ride') {
      // Walk to the line, the line, walk from it. Without a saved line, a plain dashed estimate.
      if (l.path && l.path.length > 1) {
        legs.push({ path: [prev, l.path[0]], mode: 'walk' });
        legs.push({ path: l.path, mode: 'transit', line: true });
        legs.push({ path: [l.path[l.path.length - 1], to], mode: 'walk' });
      } else legs.push({ path: [prev, to], mode: 'transit' });
      return;
    }
    const path = l.path && l.path.length > 1 ? l.path : [prev, to];
    if (l.kind === 'walk') legs.push({ path, mode: 'walk' });
    else legs.push({ path, mode: 'taxi', ...(l.road ? { road: true } : {}) });
  };
  day.stops.forEach((s, i) => {
    addLeg(s.legIn, s.at);
    points.push({ label: String(i + 1), name: s.name, time: s.arrive, location: s.at, kind: 'stop' });
    prev = s.at;
  });
  if (day.end) {
    addLeg(day.end.leg, day.end.at);
    if (!day.end.isStart) points.push({ label: '⚑', name: day.end.name, time: day.endsAt, location: day.end.at, kind: 'return' });
  }
  return { points, legs, neighborhoods: { type: 'FeatureCollection', features: [] } };
}

// ---------- UTF-8 and base64url, by hand (no TextEncoder or btoa needed on phones) ----------

export function utf8Encode(s: string): number[] {
  const out: number[] = [];
  for (const ch of s) {
    let c = ch.codePointAt(0)!;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else {
      c = Math.min(c, 0x10ffff);
      out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
  }
  return out;
}

export function utf8Decode(bytes: number[]): string {
  let out = '';
  for (let i = 0; i < bytes.length; ) {
    const b = bytes[i++];
    let c: number;
    if (b < 0x80) c = b;
    else if (b >= 0xf0) c = ((b & 7) << 18) | ((bytes[i++] & 63) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63);
    else if (b >= 0xe0) c = ((b & 15) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63);
    else c = ((b & 31) << 6) | (bytes[i++] & 63);
    out += String.fromCodePoint(Number.isFinite(c) && c <= 0x10ffff ? c : 0xfffd);
  }
  return out;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export function toBase64Url(bytes: number[]): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
    if (i + 1 < bytes.length) out += B64[(n >> 6) & 63];
    if (i + 2 < bytes.length) out += B64[n & 63];
  }
  return out;
}

export function fromBase64Url(s: string): number[] {
  const out: number[] = [];
  let buf = 0;
  let bits = 0;
  for (const ch of s) {
    const v = B64.indexOf(ch);
    if (v < 0) throw new Error('bad link');
    buf = (buf << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buf >> bits) & 0xff);
    }
  }
  return out;
}
