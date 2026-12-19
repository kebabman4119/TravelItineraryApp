/**
 * Live attractions, start/return points and neighborhood outlines from
 * OpenStreetMap via the Overpass API (keyless, fair use:
 * https://wiki.openstreetmap.org/wiki/Overpass_API#Public_Overpass_API_instances).
 *
 * The query builders and parsers are pure and unit-tested; only `runOverpass`
 * touches the network.
 */
import { isChain, isFoodOrDrink } from '../../../core/chains';
import { isClosedForGood, osmCheckDate } from '../../../core/placeCheck';
import { commonsCategory, commonsPhoto } from '../../../core/photos';
import { factsLine, osmFacts } from '../../../core/describe';
import { haversineMeters } from '../../../core/geo';
import { parseOsmOpeningHours } from '../../../core/osmHours';
import { DAYS_OF_WEEK } from '../../../core/types';
import type {
  AreaGeometry,
  Attraction,
  Category,
  CostLevel,
  LatLng,
  NeighborhoodFeature,
  OpeningHours,
  Position,
  PresetPoint,
  TimeRange,
  VisitDuration,
} from '../../../core/types';
import { config } from '../../../services/config';
import { fetchJson } from '../../../services/http';

export interface OsmElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
  members?: { type: string; ref: number; role: string; geometry?: { lat: number; lon: number }[] }[];
}

/** Wikipedia/Wikidata tags of a place, used to add descriptions and photos. */
function photoFields(tags: Record<string, string | undefined>): Partial<Attraction> {
  const p = commonsPhoto(tags);
  return p ? { photoUrl: p.url, photoCredit: p.credit, photoPage: p.page } : {};
}

export interface WikiRef {
  /** "en:Belém Tower" style tag. */
  wikipedia?: string;
  /** "Q123" */
  wikidata?: string;
}

export interface Parsed<T> {
  items: T[];
  /** Keyed by item id. */
  wiki: Map<string, WikiRef>;
}

/**
 * Public Overpass servers with the whole world, tried in order (the configured
 * one first). They are often busy; when one times out, errors or sends an error
 * page, the next is tried, and the one that worked is tried first next time.
 * List: https://wiki.openstreetmap.org/wiki/Overpass_API#Public_Overpass_API_instances
 * (maps.mail.ru moved to maps.vk.com; overpass-api.de discourages use from websites
 * and often resets connections, so it comes last.)
 */
export const OVERPASS_SERVERS = [
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.vk.com/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter',
];

/**
 * ovp.dresel.systems: free, keyless, fast, up to 4 queries at once per IP, but
 * each endpoint only holds one continent (Geofabrik extracts). Asked first when
 * the query's place is clearly inside one, never otherwise: the wrong continent
 * answers "nothing here" instead of an error.
 */
export type OverpassRegion = 'eu' | 'na' | 'ca' | 'sa' | 'as' | 'af' | 'oc';
export function regionalServer(region: OverpassRegion): string {
  return region === 'eu' ? 'https://ovp.dresel.systems/api/interpreter' : `https://ovp.dresel.systems/api-${region}/interpreter`;
}

/** Pure: the continent a point is safely inside, or undefined near the edges (then only the world servers are asked). */
export function overpassRegion(p: LatLng): OverpassRegion | undefined {
  const { lat, lng } = p;
  // Europe (Geofabrik's extract includes Turkey and the Caucasus but not Russia east of the Urals).
  if (lat >= 36.2 && lat <= 71.5 && lng >= -25 && lng <= 40) return 'eu';
  // Mexico, the US and Canada (Florida Keys included); Central America and the Caribbean are their own.
  // (The Bahamas, east of Florida below 27.5°N, are in Central America.)
  if (lat >= 24 && lat <= 72 && lng >= -168 && lng <= -52 && !(lat < 27.5 && lng > -80)) return 'na';
  // Mexico below 24°N: everything north of Guatemala and Belize (17.9°N), and Chiapas west of Guatemala.
  if (lat >= 17.9 && lat < 24 && lng >= -117.2 && lng <= -86.7) return 'na';
  if (lat >= 14.6 && lat < 17.9 && lng >= -105 && lng <= -92.3) return 'na';
  if (lat >= 7.2 && lat <= 17.8 && lng >= -92.2 && lng <= -77.2) return 'ca';
  if (lat >= 10 && lat <= 27.5 && lng >= -85 && lng <= -59.5) return 'ca';
  if (lat >= -56 && lat <= 6.5 && lng >= -82 && lng <= -34) return 'sa';
  if (lat >= -35 && lat <= 35.5 && lng >= -17.5 && lng <= 32 && !(lat > 30 && lng > 25)) return 'af';
  if (lat >= -35 && lat <= 4 && lng >= 32 && lng <= 51.5) return 'af';
  if (lat >= -10 && lat <= 55 && lng >= 60 && lng <= 146) return 'as';
  if (lat >= -47.5 && lat <= -11 && lng >= 112 && lng <= 179) return 'oc';
  return undefined;
}

let preferred: string | undefined;
/** A regional server that just failed is skipped until this time, so a down server doesn't slow every query. */
const regionalDownUntil = new Map<string, number>();
export const REGIONAL_RETRY_AFTER_MS = 5 * 60_000;
/** For tests: forget which server answered last, and any regional server that was down. */
export function resetOverpassPreference() {
  preferred = undefined;
  regionalDownUntil.clear();
}

/** Servers to ask, in order. With `near`, the fast regional server for that continent goes first (unless it just failed). */
export function overpassServers(near?: LatLng): string[] {
  let region = near ? overpassRegion(near) : undefined;
  if (region && (regionalDownUntil.get(regionalServer(region)) ?? 0) > Date.now()) region = undefined;
  return [...new Set([region && regionalServer(region), preferred, config.overpassUrl, ...OVERPASS_SERVERS].filter((x): x is string => !!x))];
}

/**
 * When every server fails in a row (they often do for a minute or two: HTTP 429
 * "too many requests", 502, 504, error pages), wait and go round again, as long
 * as the total stays within the budget. Tests shorten the waits.
 */
export const OVERPASS_RETRY = { waitsMs: [4_000, 10_000], budgetMs: 100_000 };
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** `near`: a point the query is about, so the regional server for its continent can be asked first. */
export async function runOverpass(query: string, timeoutMs = 40_000, near?: LatLng): Promise<OsmElement[]> {
  const started = Date.now();
  for (let round = 0; ; round++) {
    const errors: string[] = [];
    const result = await tryEachServer(query, timeoutMs, errors, near);
    if (result) return result;
    const wait = OVERPASS_RETRY.waitsMs[round];
    if (wait === undefined || Date.now() - started + wait > OVERPASS_RETRY.budgetMs) throw new Error([...new Set(errors)].join('; '));
    await sleep(wait);
  }
}

/**
 * Hedged requests: the free servers often sit on a query for 30-40 s before
 * answering. If the current one hasn't answered after `afterMs`, the next
 * server is asked as well, and whichever answers first wins (the others are
 * cancelled). A server that fails hands over at once, as before.
 */
export const OVERPASS_HEDGE = { afterMs: 12_000 };

async function askServer(url: string, query: string, timeoutMs: number, signal: AbortSignal): Promise<OsmElement[]> {
  const json = await fetchJson<{ elements?: OsmElement[]; remark?: string }>(
    url,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `data=${encodeURIComponent(query)}`,
      signal,
    },
    timeoutMs,
  );
  // A server-side timeout comes back as 200 with a remark and no elements.
  if (!json.elements?.length && json.remark && /timeout|out of memory|error/i.test(json.remark)) {
    throw new Error(`${new URL(url).host} gave up (${json.remark.slice(0, 80)})`);
  }
  return json.elements ?? [];
}

function tryEachServer(query: string, timeoutMs: number, errors: string[], near?: LatLng): Promise<OsmElement[] | undefined> {
  const servers = overpassServers(near);
  return new Promise((resolve) => {
    let next = 0;
    let running = 0;
    let done = false;
    let hedge: ReturnType<typeof setTimeout> | undefined;
    const ctrls: AbortController[] = [];
    const finish = (r: OsmElement[] | undefined) => {
      if (done) return;
      done = true;
      clearTimeout(hedge);
      ctrls.forEach((c) => c.abort());
      resolve(r);
    };
    const launch = () => {
      if (done) return;
      clearTimeout(hedge);
      if (next >= servers.length) {
        if (!running) finish(undefined);
        return;
      }
      const url = servers[next++];
      const ctrl = new AbortController();
      ctrls.push(ctrl);
      running++;
      if (next < servers.length) hedge = setTimeout(launch, OVERPASS_HEDGE.afterMs);
      askServer(url, query, timeoutMs, ctrl.signal).then(
        (elements) => {
          // Regional servers only know one continent, so they're never "preferred" for the next place.
          if (!url.includes('ovp.dresel.systems')) preferred = url;
          finish(elements);
        },
        (e: unknown) => {
          running--;
          if (url.includes('ovp.dresel.systems') && !ctrl.signal.aborted) regionalDownUntil.set(url, Date.now() + REGIONAL_RETRY_AFTER_MS);
          if (done) return;
          errors.push((e as Error).message);
          launch();
        },
      );
    };
    launch();
  });
}

// ---------- Attractions and preset points ----------

/** Food and nightlife are searched closer in, so the deck isn't all restaurants. */
const NEAR_FACTOR = 0.45;

/** Pure: "south,west,north,east" box around a point (Overpass bbox filters are much faster than `around`). */
export function boxAround(center: LatLng, radiusMeters: number): string {
  const dLat = radiusMeters / 111_320;
  const dLng = radiusMeters / (111_320 * Math.cos((center.lat * Math.PI) / 180));
  const f = (n: number) => n.toFixed(5);
  return `${f(center.lat - dLat)},${f(center.lng - dLng)},${f(center.lat + dLat)},${f(center.lng + dLng)}`;
}

/** Sights: the query a city needs. Kept small so busy servers can answer it. */
export function sightsQuery(center: LatLng, radiusMeters: number): string {
  return `[out:json][timeout:30][bbox:${boxAround(center, radiusMeters)}];
(
  nwr["tourism"~"^(attraction|museum|gallery|viewpoint|zoo|aquarium|theme_park)$"]["name"];
  nwr["historic"~"^(castle|monument|ruins|archaeological_site|fort|palace|city_gate|manor|tower|church|monastery)$"]["name"];
  nwr["historic"]["name"]["wikidata"];
  nwr["amenity"="place_of_worship"]["name"]["wikidata"];
  nwr["leisure"~"^(park|garden|nature_reserve)$"]["name"];
  nwr["natural"="beach"]["name"];
  nwr["amenity"="marketplace"]["name"];
  nwr["tourism"="artwork"]["name"]["wikidata"];
  nwr["shop"~"^(mall|department_store)$"]["name"];
  nwr["tourism"="artwork"]["name"]["artwork_type"~"^(mural|graffiti|sculpture|statue|installation)$"];
);
out tags center;
(
  nwr["shop"~"^(books|second_hand|antiques|vinyl|music|craft|art)$"]["name"];
);
out tags center 60;`;
}

/** Start and return points: airports, ferry or cruise terminals, stations. Needed to set up a trip, so loaded with the sights. */
export function presetsQuery(center: LatLng, radiusMeters: number): string {
  const far = boxAround(center, radiusMeters);
  return `[out:json][timeout:30];
(
  nwr["aeroway"="aerodrome"]["iata"](${boxAround(center, 40_000)});
  nwr["amenity"="ferry_terminal"]["name"](${far});
  nwr["railway"="station"]["name"](${far});
  nwr["amenity"="bus_station"]["name"](${far});
);
out tags center 40;`;
}

/** Restaurants, cafés and bars (closer in). Loaded in the background after the city is usable. */
export function foodQuery(center: LatLng, radiusMeters: number): string {
  const near = boxAround(center, radiusMeters * NEAR_FACTOR);
  return `[out:json][timeout:30];
nwr["amenity"~"^(restaurant|cafe|food_court)$"]["name"](${near});
out tags center 120;
nwr["amenity"~"^(bar|pub|nightclub)$"]["name"](${near});
out tags center 50;`;
}

export const elementRef = (e: OsmElement) => `${e.type}/${e.id}`;
export function elementLocation(e: OsmElement): LatLng | undefined {
  if (e.lat != null && e.lon != null) return { lat: e.lat, lng: e.lon };
  if (e.center) return { lat: e.center.lat, lng: e.center.lon };
  return undefined;
}

export interface Kind {
  key: string;
  label: string;
  categories: Category[];
  visit: VisitDuration;
  cost: CostLevel;
  indoor: boolean;
  mealStop?: boolean;
  /** No gate: open any time unless OSM says otherwise. */
  alwaysOpenByDefault?: boolean;
  /** Extra ranking weight for typical tourist sights. */
  weight: number;
  /** Typical hours to assume when OpenStreetMap lists none, so a bar isn't planned for 9 am. */
  assumedHours?: TimeRange[];
}

const v = (typical: number, min: number, max: number): VisitDuration => ({ typical, min, max });

/** Pure: which kind of attraction an OSM element is, or undefined to skip it. */
/** Working buildings that happen to be historic: not sights unless tagged for tourism. */
const NOT_SIGHTS = /^(townhall|courthouse|police|fire_station|school|college|university|hospital|clinic|bank|post_office|library|prison|embassy)$/;

export function classify(tags: Record<string, string>): Kind | undefined {
  const t = tags.tourism, h = tags.historic, a = tags.amenity, l = tags.leisure, s = tags.shop;
  if (!t && (tags.office || tags.government || (a && NOT_SIGHTS.test(a)))) return undefined;
  if (t === 'museum') {
    const art = tags.museum === 'art';
    return { key: 'museum', label: art ? 'Art museum' : 'Museum', categories: art ? ['museums', 'art'] : ['museums', 'history'], visit: v(75, 40, 150), cost: 2, indoor: true, weight: 1.5 };
  }
  if (t === 'gallery') return { key: 'gallery', label: 'Art gallery', categories: ['art', 'museums'], visit: v(45, 20, 90), cost: 1, indoor: true, weight: 1 };
  if (t === 'viewpoint') return { key: 'viewpoint', label: 'Viewpoint', categories: ['photo-spots', 'nature'], visit: v(20, 10, 40), cost: 0, indoor: false, alwaysOpenByDefault: true, weight: 1.5 };
  if (t === 'zoo' || t === 'aquarium') return { key: t, label: t === 'zoo' ? 'Zoo' : 'Aquarium', categories: ['nature'], visit: v(120, 60, 180), cost: 3, indoor: t === 'aquarium', weight: 1 };
  if (t === 'theme_park') return { key: 'theme_park', label: 'Theme park', categories: ['photo-spots'], visit: v(150, 90, 240), cost: 3, indoor: false, weight: 0.5 };
  if (h === 'castle' || h === 'fort' || h === 'palace' || h === 'manor')
    return { key: 'castle', label: h === 'palace' ? 'Palace' : h === 'fort' ? 'Fort' : h === 'manor' ? 'Historic manor' : 'Castle', categories: ['history', 'architecture'], visit: v(60, 30, 120), cost: 2, indoor: false, weight: 1.5 };
  if (h === 'ruins' || h === 'archaeological_site') return { key: 'ruins', label: h === 'ruins' ? 'Ruins' : 'Archaeological site', categories: ['history', 'photo-spots'], visit: v(40, 20, 90), cost: 1, indoor: false, weight: 1 };
  if (a === 'place_of_worship' || h === 'church' || h === 'monastery')
    return { key: 'worship', label: tags.building === 'cathedral' || /cathedral|catedral|kathedrale|cathédrale|duomo/i.test(tags.name ?? '') ? 'Cathedral' : h === 'monastery' ? 'Monastery' : 'Historic place of worship', categories: ['architecture', 'history'], visit: v(25, 15, 45), cost: 0, indoor: true, weight: 1 };
  if (h === 'monument' || h === 'city_gate' || h === 'tower' || h === 'memorial' || h)
    return { key: 'monument', label: h === 'city_gate' ? 'City gate' : h === 'tower' ? 'Historic tower' : 'Monument', categories: ['history', 'photo-spots'], visit: v(15, 10, 30), cost: 0, indoor: false, alwaysOpenByDefault: true, weight: 0.5 };
  if (t === 'artwork') return { key: 'artwork', label: 'Public artwork', categories: ['art', 'photo-spots'], visit: v(10, 5, 20), cost: 0, indoor: false, alwaysOpenByDefault: true, weight: 0.3 };
  if (tags.natural === 'beach') return { key: 'beach', label: 'Beach', categories: ['beaches', 'nature'], visit: v(90, 30, 180), cost: 0, indoor: false, alwaysOpenByDefault: true, weight: 1.5 };
  if (l === 'park' || l === 'garden' || l === 'nature_reserve')
    return { key: 'park', label: l === 'garden' ? 'Garden' : l === 'nature_reserve' ? 'Nature reserve' : 'Park', categories: l === 'garden' ? ['nature', 'photo-spots'] : ['nature'], visit: v(40, 20, 90), cost: 0, indoor: false, alwaysOpenByDefault: true, weight: 0 };
  if (a === 'marketplace') return { key: 'market', label: 'Market', categories: ['local-markets', 'food'], visit: v(45, 20, 75), cost: 1, indoor: false, mealStop: true, weight: 1.2 };
  if (a === 'restaurant' || a === 'food_court') return { key: 'restaurant', label: a === 'food_court' ? 'Food court' : 'Restaurant', categories: ['food'], visit: v(60, 40, 90), cost: 2, indoor: true, mealStop: true, weight: 0, assumedHours: [{ open: '11:30', close: '23:00' }] };
  if (a === 'cafe') return { key: 'cafe', label: 'Café', categories: ['food'], visit: v(30, 15, 60), cost: 1, indoor: true, mealStop: true, weight: 0, assumedHours: [{ open: '08:00', close: '19:00' }] };
  if (a === 'bar' || a === 'pub' || a === 'nightclub') return { key: 'bar', label: a === 'pub' ? 'Pub' : a === 'nightclub' ? 'Nightclub' : 'Bar', categories: ['nightlife'], visit: v(60, 30, 120), cost: 2, indoor: true, weight: 0, assumedHours: [{ open: '18:00', close: '02:00' }] };
  // Local, non-touristy finds.
  if (s === 'books') return { key: 'bookshop', label: 'Bookshop', categories: ['shopping', 'art'], visit: v(25, 10, 60), cost: 1, indoor: true, weight: 1, assumedHours: [{ open: '10:00', close: '18:00' }] };
  if (s === 'second_hand' || s === 'antiques' || s === 'vinyl' || s === 'music' || s === 'craft' || s === 'art')
    return { key: 'local-shop', label: s === 'antiques' ? 'Antiques shop' : s === 'second_hand' ? 'Vintage shop' : s === 'art' ? 'Art shop' : s === 'craft' ? 'Craft shop' : 'Record shop', categories: ['shopping', 'local-markets'], visit: v(25, 10, 60), cost: 1, indoor: true, weight: 0.8, assumedHours: [{ open: '10:00', close: '18:00' }] };
  if (t === 'attraction') return { key: 'attraction', label: 'Sight', categories: ['photo-spots'], visit: v(30, 15, 60), cost: 0, indoor: false, alwaysOpenByDefault: true, weight: 1.2 };
  if (s === 'mall' || s === 'department_store') return { key: 'mall', label: s === 'mall' ? 'Shopping mall' : 'Department store', categories: ['shopping'], visit: v(60, 30, 120), cost: 2, indoor: true, weight: 0.3 };
  return undefined;
}

/** Ranking score: notable (Wikipedia/Wikidata) first, then typical sights, then well-documented places. */
export function notability(tags: Record<string, string>, kind: Kind): number {
  return (
    (tags.wikipedia ? 1 : 0) +
    (tags.wikidata ? 1 : 0) +
    kind.weight +
    (tags.opening_hours ? 0.5 : 0) +
    (tags.website || tags['contact:website'] ? 0.3 : 0) +
    (tags.cuisine ? 0.2 : 0) +
    (tags.heritage ? 0.5 : 0)
  );
}

function hoursFor(tags: Record<string, string>, kind: Kind): OpeningHours {
  const parsed = parseOsmOpeningHours(tags.opening_hours);
  if (parsed) return parsed;
  if (kind.alwaysOpenByDefault && !tags.opening_hours) return { alwaysOpen: true, notes: 'Open space; no hours listed on OpenStreetMap.' };
  const why = tags.opening_hours ? `OpenStreetMap hours couldn't be read ("${tags.opening_hours}")` : 'No hours on OpenStreetMap';
  if (kind.assumedHours) {
    const weekly = Object.fromEntries(DAYS_OF_WEEK.map((d) => [d, kind.assumedHours!]));
    return { unknown: true, weekly, notes: `${why}; typical hours assumed.` };
  }
  return { unknown: true, notes: `${why}.` };
}

function costFor(tags: Record<string, string>, kind: Kind): CostLevel {
  if (tags.fee === 'no') return 0;
  if (tags.fee === 'yes' && kind.cost === 0) return 1;
  return kind.cost;
}

/** The mapper's own description if usable, else a line built from tags. Never invented. */
function describe(tags: Record<string, string>, kind: Kind, cityName: string, ref: string): Pick<Attraction, 'description' | 'descriptionSource'> {
  const own = tags['description:en'] ?? tags.description;
  const url = `https://www.openstreetmap.org/${ref}`;
  if (own && own.length >= 20 && own.length <= 240 && !/^https?:/.test(own)) return { description: own, descriptionSource: { kind: 'osm', url } };
  return { description: factsLine(tags, kind.label, cityName), descriptionSource: { kind: 'osm-facts', url } };
}

/** Pure: the card text and lookup ids that come from a place's OSM tags. */
export function textFields(tags: Record<string, string>, kind: Kind, cityName: string, ref: string): Pick<Attraction, 'description' | 'descriptionSource' | 'facts' | 'wikidata' | 'commonsCategory'> {
  return {
    ...describe(tags, kind, cityName, ref),
    facts: osmFacts(tags),
    wikidata: /^Q\d+$/.test(tags.wikidata ?? '') ? tags.wikidata : undefined,
    commonsCategory: commonsCategory(tags),
  };
}

/** Overpass query for the tags of known elements ("node/1", "way/2"), e.g. to refresh a saved city. */
export function tagsByIdQuery(refs: string[]): string {
  const ids = (t: string) => refs.filter((r) => r.startsWith(`${t}/`)).map((r) => r.split('/')[1]);
  const part = (t: string) => (ids(t).length ? `${t}(id:${ids(t).join(',')});` : '');
  return `[out:json][timeout:60];(${part('node')}${part('way')}${part('relation')});out tags;`;
}

const slug = (s: string) =>
  s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

export interface SelectOptions {
  /** Most attractions to keep overall. */
  max: number;
  /** Most per primary category, so one kind (e.g. parks) can't fill the deck. */
  perCategory: number;
}
export const DEFAULT_SELECT: SelectOptions = { max: 70, perCategory: 10 };

/** Pure: OSM elements -> ranked, balanced Attraction[] for one destination. */
export function parseAttractions(
  elements: OsmElement[],
  destinationId: string,
  cityName: string,
  opts: SelectOptions = DEFAULT_SELECT,
  today: string = new Date().toISOString().slice(0, 10),
): Parsed<Attraction> {
  const candidates: { a: Attraction; score: number; wiki: WikiRef }[] = [];
  for (const e of elements) {
    const tags = e.tags ?? {};
    const name = tags['name:en'] ?? tags.name;
    const loc = elementLocation(e);
    if (!name || !loc) continue;
    const kind = classify(tags);
    if (!kind) continue;
    if (isFoodOrDrink(kind.categories) && isChain(tags)) continue; // chains aren't unique to the area
    if (isClosedForGood(tags, today)) continue; // never plan a visit to a place mappers marked closed
    const extraTags = [kind.key, tags.cuisine?.split(';')[0], tags.heritage ? 'heritage' : undefined, tags.wikidata ? 'notable' : undefined]
      .filter((x): x is string => !!x)
      .map((x) => x.toLowerCase());
    candidates.push({
      score: notability(tags, kind),
      wiki: { wikipedia: tags.wikipedia, wikidata: tags.wikidata },
      a: {
        id: `${destinationId}:${e.type[0]}${e.id}-${slug(name)}`,
        destinationId,
        name,
        categories: kind.categories,
        tags: extraTags,
        ...textFields(tags, kind, cityName, elementRef(e)),
        location: loc,
        visitMinutes: kind.visit,
        cost: costFor(tags, kind),
        indoor: kind.indoor,
        mealStop: kind.mealStop,
        hours: hoursFor(tags, kind),
        website: tags.website ?? tags['contact:website'],
        checkedOn: osmCheckDate(tags),
        ...photoFields(tags),
        source: { kind: 'osm-overpass', ref: elementRef(e), verified: false },
      },
    });
  }
  candidates.sort((x, y) => y.score - x.score || x.a.name.localeCompare(y.a.name));

  const kept: Attraction[] = [];
  const wiki = new Map<string, WikiRef>();
  const perCat = new Map<Category, number>();
  for (const { a, wiki: w } of candidates) {
    if (kept.length >= opts.max) break;
    const cat = a.categories[0];
    if ((perCat.get(cat) ?? 0) >= opts.perCategory) continue;
    // The same place is often mapped twice (a building and a node inside it).
    if (kept.some((k) => k.name === a.name && haversineMeters(k.location, a.location) < 300)) continue;
    perCat.set(cat, (perCat.get(cat) ?? 0) + 1);
    kept.push(a);
    if (w.wikipedia || w.wikidata) wiki.set(a.id, w);
  }
  return { items: kept, wiki };
}

/** Pure: airports, ferry/cruise terminals and stations near the city, plus the center. */
export function parsePresetPoints(elements: OsmElement[], destinationId: string, center: LatLng, cityName: string): PresetPoint[] {
  const out: PresetPoint[] = [{ id: `${destinationId}:center`, name: `${cityName} city center`, kind: 'city-center', location: center }];
  const add = (kind: PresetPoint['kind'], limit: number, test: (t: Record<string, string>) => boolean, label: (t: Record<string, string>) => string) => {
    elements
      .filter((e) => test(e.tags ?? {}) && elementLocation(e))
      .map((e) => ({ e, d: haversineMeters(center, elementLocation(e)!) }))
      .sort((x, y) => Number(!!y.e.tags?.wikidata) - Number(!!x.e.tags?.wikidata) || x.d - y.d)
      .filter((x, i, arr) => arr.findIndex((y) => label(y.e.tags!) === label(x.e.tags!)) === i)
      .slice(0, limit)
      .forEach(({ e, d }) =>
        out.push({
          id: `${destinationId}:${e.type[0]}${e.id}`,
          name: label(e.tags!),
          kind: kind === 'ferry-terminal' && /cruise/i.test(e.tags!.name ?? '') ? 'cruise-terminal' : kind,
          location: elementLocation(e)!,
          transferMinutesFromCenter: d > 5000 ? Math.round(10 + d / 1000 / 0.5) : undefined,
        }),
      );
  };
  add('airport', 2, (t) => t.aeroway === 'aerodrome' && !!t.iata, (t) => `${t['name:en'] ?? t.name ?? 'Airport'} (${t.iata})`);
  add('ferry-terminal', 2, (t) => t.amenity === 'ferry_terminal', (t) => t['name:en'] ?? t.name);
  add('train-station', 3, (t) => t.railway === 'station', (t) => t['name:en'] ?? t.name);
  add('bus-station', 1, (t) => t.amenity === 'bus_station', (t) => t['name:en'] ?? t.name);
  return out;
}

// ---------- Neighborhoods ----------

/** Neighborhoods are looked for this many times farther out than places, then trimmed by distance. */
export const AREA_REACH = 1.8;

export function areasListQuery(center: LatLng, radiusMeters: number): string {
  return `[out:json][timeout:25][bbox:${boxAround(center, radiusMeters * AREA_REACH)}];
(
  rel["boundary"="administrative"]["admin_level"~"^(7|8|9|10|11)$"]["name"];
  rel["place"~"^(borough|suburb|quarter|neighbourhood)$"]["name"];
  rel["boundary"="political"]["political_division"="ward"]["name"];
);
out tags center;`; // wards: central Bristol, for one, is mapped as electoral wards rather than admin levels // "center" lets us drop areas far from the middle of the city
}

export function areasGeometryQuery(ids: number[]): string {
  return `[out:json][timeout:30];
rel(id:${ids.join(',')});
out geom;`; // not "out tags geom": the tags-only verbosity drops the members, and with them the outlines
}

/**
 * Pure: pick the set of areas that best reads as "neighborhoods". Explicit
 * neighborhood relations win when there are at least 3; otherwise the finest
 * administrative level with 3-40 areas.
 */
export function pickAreaIds(all: OsmElement[], near?: { center: LatLng; radiusMeters: number }): number[] {
  // Areas whose middle is well outside the search circle are outlying villages, not the city's neighborhoods.
  // The circle is generous because a city's "center" point can sit a kilometer or two from its real middle.
  const dist = (e: OsmElement) => (near && e.center ? haversineMeters(near.center, { lat: e.center.lat, lng: e.center.lon }) : 0);
  const list = near ? all.filter((e) => dist(e) <= near.radiusMeters * AREA_REACH) : all;
  const groups = new Map<string, OsmElement[]>();
  for (const e of list) {
    const key = e.tags?.place ? 'place' : e.tags?.political_division === 'ward' ? 'ward' : `admin${e.tags?.admin_level ?? ''}`;
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  // The set with the most areas (3-40) reads best as "the neighborhoods": in
  // Portugal that's the parishes (level 8), not the handful of housing estates
  // tagged place=neighbourhood. Ties go to explicit place tags, then finer levels.
  const sets: OsmElement[][] = [];
  for (const key of ['place', 'ward', 'admin11', 'admin10', 'admin9', 'admin8', 'admin7']) {
    // Too many in a set (a big city's wards): keep the 40 nearest the center.
    const g = [...(groups.get(key) ?? [])].sort((a, b) => dist(a) - dist(b)).slice(0, 40);
    if (g.length >= 3) sets.push(g);
  }
  // A set that only reaches a sliver around the center (city blocks) or that starts far from it
  // (outlying former municipalities) is a poor "neighborhoods" layer; prefer any set that is neither.
  const sensible = (g: OsmElement[]) =>
    !near || (dist(g[0]) <= near.radiusMeters * 0.6 && dist(g[g.length - 1]) >= near.radiusMeters * 0.35);
  let best: OsmElement[] = [];
  for (const pool of [sets.filter(sensible), sets]) {
    for (const g of pool) if (g.length > best.length) best = g;
    if (best.length) break;
  }
  return best.map((e) => e.id);
}

const same = (a: Position, b: Position) => a[0] === b[0] && a[1] === b[1];

/** Pure: join a relation's outer ways end to end into closed rings. */
export function assembleRings(ways: Position[][]): Position[][] {
  const left = ways.filter((w) => w.length >= 2).map((w) => [...w]);
  const rings: Position[][] = [];
  while (left.length) {
    let ring = left.shift()!;
    let grew = true;
    while (!same(ring[0], ring[ring.length - 1]) && grew) {
      grew = false;
      for (let i = 0; i < left.length; i++) {
        const w = left[i];
        const end = ring[ring.length - 1];
        const start = ring[0];
        if (same(w[0], end)) ring = ring.concat(w.slice(1));
        else if (same(w[w.length - 1], end)) ring = ring.concat([...w].reverse().slice(1));
        else if (same(w[w.length - 1], start)) ring = w.slice(0, -1).concat(ring);
        else if (same(w[0], start)) ring = [...w].reverse().slice(0, -1).concat(ring);
        else continue;
        left.splice(i, 1);
        grew = true;
        break;
      }
    }
    if (same(ring[0], ring[ring.length - 1]) && ring.length >= 4) rings.push(ring);
  }
  return rings;
}

/** Douglas-Peucker on [lng, lat] positions, keeping ring closure. */
export function simplify(ring: Position[], tolerance: number): Position[] {
  if (ring.length <= 5) return ring;
  const keep = new Array<boolean>(ring.length).fill(false);
  keep[0] = keep[ring.length - 1] = true;
  const stack: [number, number][] = [[0, ring.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop()!;
    let maxD = 0, idx = -1;
    const x1 = ring[s][0], y1 = ring[s][1], x2 = ring[e][0], y2 = ring[e][1];
    const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy);
    for (let i = s + 1; i < e; i++) {
      const x = ring[i][0], y = ring[i][1];
      const d = len === 0 ? Math.hypot(x - x1, y - y1) : Math.abs(dy * x - dx * y + x2 * y1 - y2 * x1) / len;
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (idx > 0 && maxD > tolerance) {
      keep[idx] = true;
      stack.push([s, idx], [idx, e]);
    }
  }
  const out = ring.filter((_, i) => keep[i]);
  return out.length >= 4 ? out : ring;
}

/** Pure: a short, plain description of what came back for the first few areas (for the "loaded with gaps" note). */
export function describeAreas(elements: OsmElement[], max = 3): string {
  return elements
    .filter((e) => e.type === 'relation')
    .slice(0, max)
    .map((e) => {
      const members = e.members ?? [];
      const roles = new Map<string, number>();
      members.forEach((m) => roles.set(`${m.type}:${m.role || '-'}`, (roles.get(`${m.type}:${m.role || '-'}`) ?? 0) + 1));
      const ways = members.filter((m) => m.type === 'way' && m.role !== 'inner' && m.geometry?.length);
      const rings = assembleRings(ways.map((m) => m.geometry!.map((p): Position => [p.lon, p.lat])));
      return `${e.tags?.name ?? e.id}: ${[...roles].map(([k, n]) => `${n}×${k}`).join(' ')}; ${ways.length} outer ways with geometry; ${rings.length} closed rings`;
    })
    .join(' | ');
}

const AREA_TOLERANCE = 0.00012; // about 12 m

/** Pure: relations with geometry -> neighborhood features with caution "unknown". */
export function parseAreas(elements: OsmElement[], destinationId: string, cityName: string): Parsed<NeighborhoodFeature> {
  const out: NeighborhoodFeature[] = [];
  const wiki = new Map<string, WikiRef>();
  for (const e of elements) {
    if (e.type !== 'relation' || !e.members) continue;
    const tags = e.tags ?? {};
    const name = tags['name:en'] ?? tags.name;
    if (!name) continue;
    const outer = e.members
      .filter((m) => m.type === 'way' && m.role !== 'inner' && m.geometry?.length)
      .map((m) => m.geometry!.map((p): Position => [p.lon, p.lat]));
    const rings = assembleRings(outer).map((r) => simplify(r, AREA_TOLERANCE));
    if (!rings.length) continue;
    const geometry: AreaGeometry =
      rings.length === 1 ? { type: 'Polygon', coordinates: [rings[0]] } : { type: 'MultiPolygon', coordinates: rings.map((r) => [r]) };
    out.push({
      type: 'Feature',
      geometry,
      properties: {
        id: `${destinationId}:a${e.id}`,
        destinationId,
        name,
        character: tags.place ? `Neighborhood of ${cityName}` : `District of ${cityName}`,
        description: `Area outline from OpenStreetMap.`,
        tags: [],
        visitorStatus: 'unknown',
        cautionLevel: 'unknown',
        cautionReason: 'No cited safety source for this area yet. Check local advice.',
        statusNote: 'Live area from OpenStreetMap. No travel advisory or tourism board has been checked for it, so no caution level is given.',
        statusSources: [],
        interesting: false,
        verified: false,
      },
    });
    if (tags.wikipedia || tags.wikidata) wiki.set(`${destinationId}:a${e.id}`, { wikipedia: tags.wikipedia, wikidata: tags.wikidata });
  }
  return { items: out, wiki };
}
