/**
 * "Any city": turns a city search result into everything the app needs,
 * using OpenStreetMap (Overpass) for places, start points and neighborhood
 * outlines, Wikipedia for descriptions and photos, and Open-Meteo for the time
 * zone. The result is saved on the device, so a city loads once and then works
 * offline. Seed cities (Lisbon, Key West) never come through here.
 */
import { pointInArea } from '../../../core/geo';
import type { Attraction, Destination, NeighborhoodCollection, NeighborhoodFeature } from '../../../core/types';
import { config } from '../../../services/config';
import { loadJson, removeKey, saveJson } from '../../../services/storage';
import { fetchJson } from '../../../services/http';
import { MAP_PARTS } from '../../../core/sharedCity';
import { loadSharedCity, saveSharedCity, type SharedCity } from '../../../services/sharedCities';
import type { CityResult } from './nominatim';
import {
  areasGeometryQuery,
  areasListQuery,
  describeAreas,
  foodQuery,
  presetsQuery,
  parseAreas,
  parseAttractions,
  parsePresetPoints,
  pickAreaIds,
  runOverpass,
  sightsQuery,
  type OsmElement,
} from './overpass';
import { wikiSummaries, type WikiSummary } from './wikipedia';
import { fromWikidataDescription, hasRealDescription, isLikelyNotAPhoto, usefulWikidataDescription, withArea } from '../../../core/describe';
import { applyCrime, hasCrimeData, loadCityCrime, ratedByCrimeSource } from './crime';
import { loadSafetyGuide } from './safetyGuide';
import { applyGuide } from '../../../core/safetyGuide';
import { PREBUILT } from '../../prebuilt';
import { properNames } from '../../../core/properName';
import { chooseCenter, parseWikidataCoord, wikidataCoordUrl } from '../../../core/cityCenter';

export const LIVE_TUNING = {
  /** Reload a saved city after this many days. */
  maxAgeDays: 14,
  /** Saved cities kept on the device (oldest are removed). */
  maxSavedCities: 5,
  /** Fewer places than this and the city isn't worth planning. */
  minAttractions: 5,
};

export const LIVE_DISCLAIMER =
  'Live data from OpenStreetMap, Wikipedia, Wikidata, Wikivoyage and Wikimedia Commons (each card credits its source). Places, hours and descriptions can be missing or out of date. ' +
  'Neighborhood caution comes from official open crime data where it exists, otherwise from the Wikivoyage travel guide\'s "Stay safe" section (each quoted and cited). Areas no source names say what was checked. Country-level travel advice is shown separately.';

export interface LiveCityBundle {
  destination: Destination;
  attractions: Attraction[];
  neighborhoods: NeighborhoodCollection;
  /** ISO time the data was fetched. */
  fetchedAt: string;
  /** Parts that couldn't be loaded (e.g. neighborhoods), in plain language. */
  notes?: string[];
  /**
   * Parts still to load in the background after the city became usable:
   * "food" (restaurants, cafés, bars) and "areas" (neighborhood outlines).
   */
  pending?: ('presets' | 'food' | 'areas' | 'crime' | 'safety')[];
  /** The time zone lookup failed, so this device's own zone was used. Never shared: it would be wrong for others. */
  timeZoneGuessed?: boolean;
  /** ISO time the travel-guide safety check ran (see core/safetyGuide.ts). Missing on cities saved before it existed. */
  safetyCheckedAt?: string;
  /** ISO time an official crime source was checked (see crime.ts). Missing on cities saved before their city's source was added. */
  crimeCheckedAt?: string;
}

const KEY_INDEX = 'live:index';
const keyCity = (id: string) => `live:city:${id}`;

interface LiveIndexEntry {
  id: string;
  label: string;
  fetchedAt: string;
  city: CityResult;
}

export async function savedLiveCities(): Promise<LiveIndexEntry[]> {
  return (await loadJson<LiveIndexEntry[]>(KEY_INDEX)) ?? [];
}

export async function loadSavedCity(id: string): Promise<LiveCityBundle | undefined> {
  const b = await loadJson<LiveCityBundle>(keyCity(id));
  return b && properNames(b);
}

async function remember(bundle: LiveCityBundle, city: CityResult) {
  await saveJson(keyCity(bundle.destination.id), bundle);
  const index = (await savedLiveCities()).filter((e) => e.id !== city.id);
  index.unshift({ id: city.id, label: city.label, fetchedAt: bundle.fetchedAt, city });
  for (const old of index.splice(LIVE_TUNING.maxSavedCities)) await removeKey(keyCity(old.id));
  await saveJson(KEY_INDEX, index);
}

/** Ahead-of-time copy of a city shipped with the app, if there is one. */
export function prebuiltFor(id: string): LiveCityBundle | undefined {
  const b = PREBUILT.find((p) => p.city.id === id)?.load();
  return b && properNames(b);
}

/** Shipped copies are trusted for this long; after that the app tries a live refresh first. */
const PREBUILT_MAX_AGE_DAYS = 365;

export function isFresh(fetchedAt: string, now = Date.now()): boolean {
  return now - Date.parse(fetchedAt) < LIVE_TUNING.maxAgeDays * 86_400_000;
}

async function timeZoneFor(city: CityResult): Promise<{ zone: string; guessed: boolean }> {
  try {
    const q = new URLSearchParams({
      latitude: String(city.center.lat),
      longitude: String(city.center.lng),
      timezone: 'auto',
      forecast_days: '1',
      daily: 'sunset',
    });
    const json = await fetchJson<{ timezone?: string }>(`${config.openMeteoBaseUrl}/forecast?${q.toString()}`, {}, 15_000);
    if (json.timezone && json.timezone !== 'GMT') return { zone: json.timezone, guessed: false };
  } catch {
    /* fall through */
  }
  return { zone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', guessed: true };
}

export type Progress = (step: string) => void;

// ---------- Background enrichment: who is running, who is listening ----------

type Listener = (cityId: string) => void;
const listeners = new Set<Listener>();
const running = new Map<string, Promise<void>>();
/** A start-points request the quick part stopped waiting for; the background part picks up its answer. */
const presetsInFlight = new Map<string, Promise<{ ok: OsmElement[]; err: unknown }>>();
const PRESETS_PATIENCE_MS = 10_000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<undefined>((r) => (timer = setTimeout(() => r(undefined), ms)))]).finally(() => clearTimeout(timer));
}
const attempted = new Set<string>();

/** Be told when a city's saved data changed (or a background load started or finished). */
export function subscribeLiveUpdates(fn: Listener): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}
const emit = (id: string) => listeners.forEach((fn) => fn(id));
export const isEnriching = (id: string) => running.has(id);
/** For tests: forget which cities already tried to finish loading this session. */
export function resetLiveSession() {
  attempted.clear();
}
/** Resolves when the city's background loading is done (immediately if there is none). */
export const waitForEnrichment = (id: string) => running.get(id) ?? Promise.resolve();

/**
 * Load a city so it can be planned with. This is the quick part: sights,
 * start/return points, time zone and Wikipedia text and photos. Restaurants and
 * neighborhoods continue in the background (see `enrich`); the city's saved data
 * updates when they arrive. Throws a readable Error if the core part can't load.
 */
export async function prepareLiveCity(city: CityResult, onProgress: Progress = () => {}, force = false): Promise<LiveCityBundle> {
  let saved = await loadSavedCity(city.id);
  const shipped = prebuiltFor(city.id);
  if (!saved && shipped) {
    // First time on this device: use the copy that came with the app, no servers needed.
    if (!force && Date.now() - Date.parse(shipped.fetchedAt) < PREBUILT_MAX_AGE_DAYS * 86_400_000) {
      const crime = needsCrime(shipped, city);
      const add = needsSafety(shipped) || crime;
      await remember(shipped, city);
      if (add) startEnrichment(city);
      return shipped;
    }
    saved = shipped;
  }
  // A shipped copy stays trusted once it is saved on the device, not just the first time.
  const fromShipped = !!saved && saved.fetchedAt === shipped?.fetchedAt && Date.now() - Date.parse(saved.fetchedAt) < PREBUILT_MAX_AGE_DAYS * 86_400_000;
  if (saved && !force && (fromShipped || isFresh(saved.fetchedAt))) {
    await queueMissingParts(saved, city);
    if (saved.pending?.length) startEnrichment(city);
    return saved;
  }

  // Someone may have opened this city already: their copy takes a second, not a minute.
  let shared: SharedCity | undefined;
  if (!force) {
    onProgress('Checking for a ready-made copy…');
    shared = await loadSharedCity(city);
    if (shared?.fresh) {
      // Already have that copy (or a newer one) here, with its safety check done.
      if (saved && saved.fetchedAt >= shared.fetchedAt && !hasMapGaps(saved)) {
        await queueMissingParts(saved, city);
        if (saved.pending?.length) startEnrichment(city);
        return saved;
      }
      return adoptShared(shared, city);
    }
  }

  try {
    const bundle = await fetchCore(city, onProgress);
    await remember(bundle, city);
    shareCity(bundle);
    startEnrichment(city, true);
    return bundle;
  } catch (e) {
    // No signal or a busy server: an older saved copy is better than nothing.
    if (saved) return saved;
    if (shared) return adoptShared(shared, city);
    throw e;
  }
}

/** Offers a live-loaded city to the shared cache, without making anyone wait for it. */
function shareCity(b: LiveCityBundle): void {
  if (!b.timeZoneGuessed) void saveSharedCity(b);
}

const hasMapGaps = (b: LiveCityBundle) => MAP_PARTS.some((p) => b.pending?.includes(p));

/** Saves a shared copy on this device and loads what it doesn't have: safety checks, and any part nobody has loaded yet. */
async function adoptShared(shared: SharedCity, city: CityResult): Promise<LiveCityBundle> {
  const bundle: LiveCityBundle = {
    destination: shared.destination,
    attractions: shared.attractions,
    neighborhoods: emptyAreas(city.id),
    fetchedAt: shared.fetchedAt,
    notes: [],
    pending: [...shared.missing, ...(hasCrimeData(city) ? (['crime'] as const) : []), 'safety'],
  };
  bundle.neighborhoods.features = shared.areas;
  assignAreas(bundle.attractions, shared.areas);
  await remember(properNames(bundle), city);
  startEnrichment(city, true);
  return bundle;
}

/**
 * Cities saved (or shipped) before the travel-guide safety check existed get it
 * queued as a background part. Mutates the bundle; true if it changed.
 */
export function needsSafety(bundle: LiveCityBundle): boolean {
  if (bundle.safetyCheckedAt || bundle.pending?.includes('safety') || !bundle.neighborhoods.features.length) return false;
  bundle.pending = [...(bundle.pending ?? []), 'safety'];
  return true;
}

/** Queues (and saves) the background parts a saved city is missing, e.g. one saved before the safety check existed. */
export async function queueMissingParts(bundle: LiveCityBundle, city: CityResult): Promise<void> {
  const crime = needsCrime(bundle, city);
  if (needsSafety(bundle) || crime) await remember(bundle, city);
}

/**
 * Cities saved (or shipped) before their official crime source was added get it
 * queued, followed by the travel-guide check again so its warnings sit on top of
 * the new numbers. Mutates the bundle; true if it changed.
 */
export function needsCrime(bundle: LiveCityBundle, city: Pick<CityResult, 'country' | 'center'>): boolean {
  const areas = bundle.neighborhoods.features;
  if (bundle.crimeCheckedAt || bundle.pending?.includes('crime') || !areas.length || !hasCrimeData(city) || areas.some(ratedByCrimeSource)) return false;
  const rest = (bundle.pending ?? []).filter((p) => p !== 'safety');
  bundle.pending = [...rest, 'crime', 'safety'];
  delete bundle.safetyCheckedAt;
  return true;
}

/** Continue loading a saved city's missing parts, once per app session. */
export function startEnrichment(city: CityResult, again = false): void {
  if (running.has(city.id) || (!again && attempted.has(city.id))) return;
  attempted.add(city.id);
  const job = enrich(city)
    .catch(() => undefined)
    .finally(() => {
      running.delete(city.id);
      emit(city.id);
    });
  running.set(city.id, job);
  emit(city.id);
}

/** The search result with its center moved to the Wikidata coordinates when those are trustworthy. Never throws. */
export async function withBetterCenter(city: CityResult): Promise<CityResult> {
  if (!city.wikidata) return city;
  try {
    const json = await fetchJson(wikidataCoordUrl(city.wikidata), {}, 8_000);
    return { ...city, center: chooseCenter(city.center, city.bbox, parseWikidataCoord(json)) };
  } catch {
    return city;
  }
}

const emptyAreas = (destinationId: string): NeighborhoodCollection => ({
  type: 'FeatureCollection',
  metadata: {
    destinationId,
    sampleData: false,
    notice: LIVE_DISCLAIMER,
    disclaimer:
      'Area outlines come from OpenStreetMap. Caution levels are only given where a cited source (official crime data or the Wikivoyage travel guide) names the area, and none is ever based on demographic data. Conditions change: check current local advice and use your own judgment.',
  },
  features: [],
});

async function fetchCore(rawCity: CityResult, onProgress: Progress): Promise<LiveCityBundle> {
  // The time zone doesn't change with a center that moves a kilometer or two: ask while the center is refined.
  const tzP = timeZoneFor(rawCity);
  const city = await withBetterCenter(rawCity);
  const id = city.id;
  const radius = config.liveRadiusMeters;
  const notes: string[] = [];

  onProgress('Finding sights on OpenStreetMap… (this can take a minute; the free servers are often busy)');
  // Time zone, sights and start/return points don't depend on each other.
  const presetsP = runOverpass(presetsQuery(city.center, radius), undefined, city.center).then(
    (ok) => ({ ok, err: undefined as unknown }),
    (err: unknown) => ({ ok: [] as OsmElement[], err }),
  );
  let sights: OsmElement[];
  try {
    sights = await runOverpass(sightsQuery(city.center, radius), undefined, city.center);
  } catch (e) {
    throw new Error(
      `OpenStreetMap's free place servers are busy right now, so ${city.name} couldn't load. Try again in a few minutes. (${(e as Error).message})`,
    );
  }
  const { items: attractions, wiki } = parseAttractions(sights, id, city.name);
  if (attractions.length < LIVE_TUNING.minAttractions) {
    throw new Error(`Only ${attractions.length} places found near the center of ${city.name} on OpenStreetMap. Try a larger town or city nearby.`);
  }

  onProgress('Adding descriptions and photos from Wikipedia…');
  const refs = new Map(wiki);
  if (city.wikipedia) refs.set(id, { wikipedia: city.wikipedia });
  const wdText = new Map<string, string>();
  const [summaries, presets, tz] = await Promise.all([wikiSummaries(refs, wdText), withTimeout(presetsP, PRESETS_PATIENCE_MS), tzP]);
  const pending: NonNullable<LiveCityBundle['pending']> = ['food', 'areas'];
  if (hasCrimeData(city)) pending.push('crime');
  pending.push('safety');
  if (!presets) {
    // Slow server: don't make the user wait for airports and stations. They arrive with the background part.
    presetsInFlight.set(id, presetsP);
    pending.unshift('presets');
  } else if (presets.err) {
    notes.push(`Airports and stations couldn't load: ${(presets.err as Error).message}`);
    pending.unshift('presets');
  }
  applyWikiText(attractions, summaries, wdText);

  const destination: Destination = {
    id,
    name: city.name,
    country: city.country,
    kind: 'other',
    timeZone: tz.zone,
    currency: '',
    center: city.center,
    bbox: city.bbox,
    defaultZoom: 14,
    presetPoints: parsePresetPoints(presets?.ok ?? [], id, city.center, city.name),
    summary: summaries.get(id)?.lang === 'en' ? summaries.get(id)!.extract : `${city.label}. Places from OpenStreetMap.`,
    sampleData: false,
    origin: 'osm',
    osmRef: city.osmRef,
  };
  return {
    destination,
    attractions,
    neighborhoods: emptyAreas(id),
    fetchedAt: new Date().toISOString(),
    notes,
    pending,
    ...(tz.guessed ? { timeZoneGuessed: true } : {}),
  };
}

/**
 * Pure: put Wikipedia text and photos onto places. English Wikipedia text wins;
 * otherwise Wikidata's English one-line description (with the tag facts) replaces
 * a line built from tags. Other languages still give a photo. Logos, maps and
 * coats of arms don't count as photos.
 */
export function applyWikiText(attractions: Attraction[], summaries: Map<string, WikiSummary>, wdText: Map<string, string>): void {
  for (const a of attractions) {
    const s = summaries.get(a.id);
    const desc = wdText.get(a.id);
    if (s?.lang === 'en') {
      a.description = s.extract;
      a.descriptionSource = { kind: 'wikipedia', url: s.url };
    } else if (!hasRealDescription(a) && usefulWikidataDescription(desc) && a.wikidata) {
      a.description = fromWikidataDescription(desc!, a.facts);
      a.descriptionSource = { kind: 'wikidata', url: `https://www.wikidata.org/wiki/${a.wikidata}` };
    }
    if (s?.thumbnail && !a.photoUrl && !isLikelyNotAPhoto(s.thumbnail)) {
      a.photoUrl = s.thumbnail;
      a.photoCredit = 'Image via Wikipedia';
      a.photoPage = s.url;
    }
  }
}

/** Areas without a Wikipedia text get a plain, true description built from this app's own data. */
export function finishAreaText(areas: NeighborhoodFeature[], attractions: Attraction[], cityName: string): void {
  for (const f of areas) {
    if (!/^Area outline from OpenStreetMap/.test(f.properties.description)) continue;
    const here = attractions.filter((a) => a.neighborhoodId === f.properties.id && a.categories[0] !== 'food');
    const top = here.slice(0, 3).map((a) => a.name);
    f.properties.description = top.length
      ? `${f.properties.name} is a district of ${cityName}. Places to see here include ${top.join(', ')}${here.length > 3 ? ` and ${here.length - 3} more` : ''}.`
      : `${f.properties.name} is a district of ${cityName}, outlined from OpenStreetMap. None of the places in this app are inside it.`;
  }
}

/** Pure: which neighborhood each place sits in, and which areas have enough sights to count as "interesting". */
export function assignAreas(attractions: Attraction[], areas: NeighborhoodFeature[]): void {
  for (const a of attractions) {
    const f = areas.find((n) => pointInArea(a.location, n.geometry));
    a.neighborhoodId = f?.properties.id;
  }
  for (const f of areas) {
    const n = attractions.filter((a) => a.neighborhoodId === f.properties.id && a.categories[0] !== 'food').length;
    f.properties.interesting = n >= 3;
  }
}

/** Restaurants and neighborhoods, merged into the saved city. Never removes places the user may already have swiped. */
async function enrich(rawCity: CityResult): Promise<void> {
  const id = rawCity.id;
  const saved = await loadSavedCity(id);
  if (!saved?.pending?.length) return;
  // Use the refined center that fetchCore saved, not the search result's.
  const city: CityResult = { ...rawCity, center: saved.destination.center ?? rawCity.center };
  const radius = config.liveRadiusMeters;
  const todo = new Set(saved.pending);
  const notes: string[] = [];
  const attractions = [...saved.attractions];
  let areas = saved.neighborhoods.features;

  const ask = (q: string, timeout?: number) =>
    runOverpass(q, timeout, city.center).then(
      (ok) => ({ ok, err: undefined as unknown }),
      (err: unknown) => ({ ok: [] as OsmElement[], err }),
    );
  let destination = saved.destination;
  // Restaurants and the neighborhood list don't depend on the start points: ask for all three at once.
  const presetsP = todo.has('presets') ? (presetsInFlight.get(id) ?? ask(presetsQuery(city.center, radius))) : undefined;
  const foodP = todo.has('food') ? ask(foodQuery(city.center, radius)) : undefined;
  const listP = todo.has('areas') ? ask(areasListQuery(city.center, radius), 45_000) : undefined;
  if (presetsP) {
    const r = await presetsP;
    presetsInFlight.delete(id);
    if (r.err) notes.push(`Airports and stations couldn't load: ${(r.err as Error).message}`);
    else {
      destination = { ...destination, presetPoints: parsePresetPoints(r.ok, id, city.center, city.name) };
      todo.delete('presets');
    }
  }

  if (foodP) {
    const r = await foodP;
    if (r.err) notes.push(`Restaurants and bars couldn't load: ${(r.err as Error).message}`);
    else {
      const have = new Set(attractions.map((a) => a.id));
      const food = parseAttractions(r.ok, id, city.name, { max: 30, perCategory: 15 });
      const fresh = food.items.filter((a) => !have.has(a.id));
      if (food.wiki.size) {
        const wdText = new Map<string, string>();
        applyWikiText(fresh, await wikiSummaries(food.wiki, wdText), wdText);
      }
      attractions.push(...fresh);
      todo.delete('food');
    }
  }

  if (listP) {
    const r = await listP;
    if (r.err) notes.push(`Neighborhoods couldn't load: ${(r.err as Error).message}`);
    else {
      const ids = pickAreaIds(r.ok, { center: city.center, radiusMeters: radius });
      if (!ids.length) {
        const levels = [...new Set(r.ok.map((e) => e.tags?.place ?? `admin_level ${e.tags?.admin_level}`))].join(', ');
        notes.push(`No usable neighborhood outlines on OpenStreetMap near the center (found ${r.ok.length}: ${levels || 'none'}).`);
        todo.delete('areas'); // nothing to retry
      } else {
        try {
          const geo = await runOverpass(areasGeometryQuery(ids), 60_000, city.center);
          const parsed = parseAreas(geo, id, city.name);
          if (!parsed.items.length) {
            notes.push(`Neighborhood outlines came back incomplete (${geo.length} areas, none closed). ${describeAreas(geo)}`);
          } else {
            const summaries = await wikiSummaries(parsed.wiki);
            for (const f of parsed.items) {
              const s = summaries.get(f.properties.id);
              if (s?.lang === 'en') f.properties.description = s.extract;
            }
            areas = parsed.items;
            todo.delete('areas');
          }
        } catch (e) {
          notes.push(`Neighborhoods couldn't load: ${(e as Error).message}`);
        }
      }
    }
  }

  // Relative street-crime caution, only where an official open source exists (see crime.ts).
  let crimeCheckedAt = saved.crimeCheckedAt;
  const crimeWanted = hasCrimeData(city) && todo.has('crime') && !todo.has('areas') && areas.length > 0 && !areas.some(ratedByCrimeSource);
  if (crimeWanted) {
    try {
      const result = await loadCityCrime(city, areas);
      if (result) applyCrime(areas, result, city.name);
      else notes.push('Crime data: too little data to compare areas, so they stay "Caution unknown".');
      crimeCheckedAt = new Date().toISOString();
      todo.delete('crime');
    } catch (e) {
      notes.push(`Crime data couldn't load: ${(e as Error).message}`);
      todo.add('crime');
    }
  } else if (todo.has('crime') && (!hasCrimeData(city) || (!todo.has('areas') && (areas.length === 0 || areas.some(ratedByCrimeSource))))) todo.delete('crime');

  // Travel-guide caution for areas no crime source rated (see core/safetyGuide.ts). Runs after crime, which rewrites areas it rates.
  let safetyCheckedAt = saved.safetyCheckedAt;
  if (todo.has('safety') && !todo.has('areas') && !todo.has('crime')) {
    if (!areas.length) todo.delete('safety');
    else {
      try {
        const guide = await loadSafetyGuide(city.name, city.center);
        applyGuide(areas, guide, city.name);
        if (!guide) notes.push('Safety: Wikivoyage has no "Stay safe" section for this city, so unrated areas stay "Caution unknown".');
        safetyCheckedAt = new Date().toISOString();
        todo.delete('safety');
      } catch (e) {
        notes.push(`Safety guide couldn't load: ${(e as Error).message}`);
      }
    }
  }

  assignAreas(attractions, areas);
  finishAreaText(areas, attractions, city.name);
  const areaName = new Map(areas.map((f) => [f.properties.id, f.properties.name]));
  for (const a of attractions) a.description = withArea(a, a.neighborhoodId ? areaName.get(a.neighborhoodId) : undefined, city.name);
  const bundle: LiveCityBundle = {
    ...saved,
    destination,
    attractions,
    neighborhoods: { ...saved.neighborhoods, features: areas },
    notes: [...(saved.notes ?? []).filter((n) => !/^(Airports|Restaurants|Neighborhoods|No usable|Neighborhood outlines|Crime data|Safety)/.test(n)), ...notes],
    pending: [...todo],
    ...(safetyCheckedAt ? { safetyCheckedAt } : {}),
    ...(crimeCheckedAt ? { crimeCheckedAt } : {}),
  };
  await remember(bundle, city);
  // Only when this run added map data: a re-run of the safety check has nothing new for others.
  if (MAP_PARTS.some((p) => saved.pending!.includes(p) && !todo.has(p))) shareCity(bundle);
}
