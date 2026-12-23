/**
 * What goes into, and comes out of, the shared city cache. Pure logic; the
 * requests are made in src/services/sharedCities.ts.
 *
 * Any copy of the app can save a city, so a shared copy is treated as a
 * stranger's data and rebuilt field by field:
 *  - The city's own name, country and outline come from this device's search.
 *  - Safety ratings are never shared. Every device checks the cited sources itself.
 *  - Links may only lead to Wikipedia, its sister projects and OpenStreetMap, so
 *    places' own websites are left out.
 *  - Anything malformed is dropped; too little left means "no shared copy".
 */
import { chooseCenter } from './cityCenter';
import { haversineMeters } from './geo';
import { UNCHECKED_SAFETY } from './safetyGuide';
import {
  CATEGORIES,
  DAYS_OF_WEEK,
  type AreaGeometry,
  type Attraction,
  type BBox,
  type Destination,
  type LatLng,
  type NeighborhoodFeature,
  type OpeningHours,
  type Position,
  type PresetPoint,
  type TextSource,
  type TimeRange,
} from './types';

/** Parts of a city that come from the map servers, and so are worth sharing. */
export const MAP_PARTS = ['presets', 'food', 'areas'] as const;
export type MapPart = (typeof MAP_PARTS)[number];

export interface SharedCityParts {
  destination: Destination;
  attractions: Attraction[];
  areas: NeighborhoodFeature[];
  /** Map parts nobody has managed to load yet. */
  missing: MapPart[];
}

/** The search result fields a shared copy is checked against. */
export interface CityIdentity {
  id: string;
  osmRef: string;
  name: string;
  country: string;
  label: string;
  center: LatLng;
  bbox: BBox;
}

const LIMITS = { minAttractions: 5, maxAttractions: 400, maxAreas: 200, maxPresets: 60, placeMeters: 40_000, presetMeters: 200_000, areaMeters: 100_000 };

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v.trim() ? v.slice(0, max) : undefined);
const num = (v: unknown, min: number, max: number): number | undefined => (typeof v === 'number' && v >= min && v <= max ? v : undefined);
const oneOf = <T extends string>(v: unknown, allowed: readonly T[]): T | undefined => allowed.find((a) => a === v);

function point(v: unknown): LatLng | undefined {
  const lat = num(obj(v).lat, -90, 90);
  const lng = num(obj(v).lng, -180, 180);
  return lat === undefined || lng === undefined ? undefined : { lat, lng };
}

const TRUSTED_LINK = /^https:\/\/([a-z0-9-]+\.)*(wikipedia|wikimedia|wikidata|wikivoyage|openstreetmap)\.org\//;
const PHOTO_LINK = /^https:\/\/(upload|thumb|commons)\.wikimedia\.org\//;
const link = (v: unknown, allowed: RegExp) => (typeof v === 'string' && v.length <= 1000 && allowed.test(v) ? v : undefined);

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$|^24:00$/;
function hours(v: unknown): OpeningHours {
  const h = obj(v);
  const weekly: NonNullable<OpeningHours['weekly']> = {};
  for (const day of DAYS_OF_WEEK) {
    const ranges = arr(obj(h.weekly)[day]).filter((r): r is TimeRange => {
      const { open, close } = obj(r);
      return typeof open === 'string' && typeof close === 'string' && HHMM.test(open) && HHMM.test(close) && open !== close;
    });
    if (ranges.length) weekly[day] = ranges.slice(0, 6).map(({ open, close }) => ({ open, close }));
  }
  const hasWeek = Object.keys(weekly).length > 0;
  const notes = text(h.notes, 300);
  return {
    ...(h.alwaysOpen === true ? { alwaysOpen: true } : {}),
    ...(hasWeek ? { weekly } : {}),
    ...(notes ? { notes } : {}),
    ...(h.unknown === true || (h.alwaysOpen !== true && !hasWeek) ? { unknown: true } : {}),
  };
}

function attraction(v: unknown, cityId: string, center: LatLng): Attraction | undefined {
  const a = obj(v);
  const id = text(a.id, 120);
  const name = text(a.name, 200);
  const location = point(a.location);
  const categories = [...new Set(arr(a.categories).flatMap((c) => oneOf(c, CATEGORIES) ?? []))];
  const visit = obj(a.visitMinutes);
  const [min, typical, max] = [visit.min, visit.typical, visit.max].map((m) => num(m, 1, 24 * 60));
  if (!id?.startsWith(`${cityId}:`) || !name || !location || !categories.length || !min || !typical || !max || min > typical || typical > max) return undefined;
  if (haversineMeters(center, location) > LIMITS.placeMeters) return undefined;

  const textFrom = obj(a.descriptionSource);
  const kind = oneOf(textFrom.kind, ['wikipedia', 'wikivoyage', 'wikidata', 'osm', 'osm-facts'] as const);
  const descriptionSource: TextSource | undefined = kind && { kind, url: link(textFrom.url, TRUSTED_LINK) };
  const facts = arr(a.facts).flatMap((f) => text(f, 80) ?? []).slice(0, 12);
  const photoUrl = link(a.photoUrl, PHOTO_LINK);
  const out: Attraction = {
    id,
    destinationId: cityId,
    name,
    categories,
    tags: arr(a.tags).flatMap((t) => text(t, 60)?.toLowerCase() ?? []).slice(0, 20),
    description: text(a.description, 600) ?? '',
    descriptionSource,
    facts: facts.length ? facts : undefined,
    wikidata: typeof a.wikidata === 'string' && /^Q\d{1,12}$/.test(a.wikidata) ? a.wikidata : undefined,
    commonsCategory: text(a.commonsCategory, 200),
    fame: num(a.fame, 0, 1000),
    location,
    visitMinutes: { min, typical, max },
    cost: ([0, 1, 2, 3] as const).find((c) => c === a.cost) ?? 1,
    indoor: a.indoor === true,
    mealStop: a.mealStop === true ? true : undefined,
    hours: hours(a.hours),
    photoUrl,
    photoCredit: photoUrl && text(a.photoCredit, 200),
    photoPage: photoUrl && link(a.photoPage, TRUSTED_LINK),
    checkedOn: typeof a.checkedOn === 'string' && /^\d{4}(-\d{2}){0,2}$/.test(a.checkedOn) ? a.checkedOn : undefined,
    source: { kind: 'osm-overpass', ref: text(obj(a.source).ref, 40), verified: false },
  };
  // Leave absent fields absent, like a freshly loaded place.
  return Object.fromEntries(Object.entries(out).filter(([, x]) => x !== undefined)) as unknown as Attraction;
}

function polygon(v: unknown, center: LatLng): Position[][] | undefined {
  const rings = arr(v).map((ring) =>
    arr(ring).map((p): Position | undefined => {
      const [lng, lat] = arr(p);
      const at = point({ lat, lng });
      return at && haversineMeters(center, at) <= LIMITS.areaMeters ? [at.lng, at.lat] : undefined;
    }),
  );
  const ok = rings.length > 0 && rings.every((r) => r.length >= 4 && r.every(Boolean) && r[0]![0] === r[r.length - 1]![0] && r[0]![1] === r[r.length - 1]![1]);
  return ok ? (rings as Position[][]) : undefined;
}

function geometry(v: unknown, center: LatLng): AreaGeometry | undefined {
  const g = obj(v);
  if (g.type === 'Polygon') {
    const coordinates = polygon(g.coordinates, center);
    return coordinates && { type: 'Polygon', coordinates };
  }
  if (g.type !== 'MultiPolygon') return undefined;
  const polys = arr(g.coordinates).map((p) => polygon(p, center));
  return polys.length && polys.every(Boolean) ? { type: 'MultiPolygon', coordinates: polys as Position[][][] } : undefined;
}

function area(v: unknown, cityId: string, center: LatLng): NeighborhoodFeature | undefined {
  const p = obj(obj(v).properties);
  const id = text(p.id, 120);
  const name = text(p.name, 120);
  const shape = geometry(obj(v).geometry, center);
  if (!id?.startsWith(`${cityId}:`) || !name || !shape) return undefined;
  return {
    type: 'Feature',
    geometry: shape,
    properties: {
      id,
      destinationId: cityId,
      name,
      character: text(p.character, 200) ?? 'District',
      description: text(p.description, 600) ?? 'Area outline from OpenStreetMap.',
      tags: [],
      ...UNCHECKED_SAFETY,
      statusSources: [],
      interesting: p.interesting === true,
      verified: false,
    },
  };
}

const PRESET_KINDS: readonly PresetPoint['kind'][] = ['airport', 'cruise-terminal', 'ferry-terminal', 'train-station', 'bus-station', 'city-center', 'landmark'];
function preset(v: unknown, cityId: string, center: LatLng): PresetPoint | undefined {
  const p = obj(v);
  const id = text(p.id, 120);
  const name = text(p.name, 200);
  const kind = oneOf(p.kind, PRESET_KINDS);
  const location = point(p.location);
  if (!id?.startsWith(`${cityId}:`) || !name || !kind || !location || haversineMeters(center, location) > LIMITS.presetMeters) return undefined;
  const minutes = num(p.transferMinutesFromCenter, 0, 600);
  return { id, name, kind, location, ...(minutes !== undefined ? { transferMinutesFromCenter: minutes } : {}) };
}

function timeZone(v: unknown): string | undefined {
  try {
    return typeof v === 'string' && new Intl.DateTimeFormat('en', { timeZone: v }) ? v : undefined;
  } catch {
    return undefined;
  }
}

function uniqueById<T>(xs: T[], id: (x: T) => string): T[] {
  return [...new Map(xs.map((x) => [id(x), x])).values()];
}

/** A shared copy checked and rebuilt for this city, or undefined when it can't be used. */
export function readSharedCity(raw: unknown, city: CityIdentity): SharedCityParts | undefined {
  const b = obj(raw);
  const d = obj(b.destination);
  const zone = timeZone(d.timeZone);
  if (d.id !== city.id || !zone) return undefined;
  const center = chooseCenter(city.center, city.bbox, point(d.center));
  const attractions = uniqueById(arr(b.attractions).slice(0, LIMITS.maxAttractions).flatMap((a) => attraction(a, city.id, center) ?? []), (a) => a.id);
  if (attractions.length < LIMITS.minAttractions) return undefined;
  const areas = uniqueById(arr(obj(b.neighborhoods).features).slice(0, LIMITS.maxAreas).flatMap((f) => area(f, city.id, center) ?? []), (f) => f.properties.id);
  const presetPoints = uniqueById(arr(d.presetPoints).slice(0, LIMITS.maxPresets).flatMap((p) => preset(p, city.id, center) ?? []), (p) => p.id);
  return {
    destination: {
      id: city.id,
      name: city.name,
      country: city.country,
      kind: 'other',
      timeZone: zone,
      currency: '',
      center,
      bbox: city.bbox,
      defaultZoom: 14,
      presetPoints,
      summary: text(d.summary, 600) ?? `${city.label}. Places from OpenStreetMap.`,
      sampleData: false,
      origin: 'osm',
      osmRef: city.osmRef,
    },
    attractions,
    areas,
    missing: MAP_PARTS.filter((p) => arr(b.pending).includes(p)),
  };
}

/** What this device saves for others: map data only, with safety ratings and websites taken out. */
export function toSharedCity(b: { destination: Destination; attractions: Attraction[]; neighborhoods: { features: NeighborhoodFeature[] }; pending?: string[] }) {
  return {
    destination: b.destination,
    attractions: b.attractions.map(({ website, ...a }) => a),
    neighborhoods: {
      features: b.neighborhoods.features.map((f) => ({ ...f, properties: { ...f.properties, ...UNCHECKED_SAFETY, statusSources: [] } })),
    },
    pending: MAP_PARTS.filter((p) => b.pending?.includes(p)),
  };
}
