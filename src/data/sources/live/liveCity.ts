/**
 * "Any city": turns a city search result into everything the app needs,
 * using OpenStreetMap (Overpass) for places, start points and neighborhood
 * outlines, Wikipedia for descriptions and photos, and Open-Meteo for the time
 * zone. The result is saved on the device, so a city loads once and then works
 * offline. Seed cities (Lisbon, Key West) never come through here.
 */
import { pointInArea } from '../../../core/geo';
import type { Attraction, Destination, NeighborhoodCollection } from '../../../core/types';
import { config } from '../../../services/config';
import { loadJson, removeKey, saveJson } from '../../../services/storage';
import { fetchJson } from './http';
import type { CityResult } from './nominatim';
import {
  areasGeometryQuery,
  areasListQuery,
  describeAreas,
  extrasQuery,
  parseAreas,
  parseAttractions,
  parsePresetPoints,
  pickAreaIds,
  runOverpass,
  sightsQuery,
  type OsmElement,
} from './overpass';
import { wikiSummaries } from './wikipedia';

export const LIVE_TUNING = {
  /** Reload a saved city after this many days. */
  maxAgeDays: 14,
  /** Saved cities kept on the device (oldest are removed). */
  maxSavedCities: 5,
  /** Fewer places than this and the city isn't worth planning. */
  minAttractions: 5,
};

export const LIVE_DISCLAIMER =
  'Live data from OpenStreetMap and Wikipedia. Places, hours and descriptions can be missing or out of date. ' +
  'No travel advisory has been checked for this city, so neighborhoods show "Caution unknown".';

export interface LiveCityBundle {
  destination: Destination;
  attractions: Attraction[];
  neighborhoods: NeighborhoodCollection;
  /** ISO time the data was fetched. */
  fetchedAt: string;
  /** Parts that couldn't be loaded (e.g. neighborhoods), in plain language. */
  notes?: string[];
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
  return loadJson<LiveCityBundle>(keyCity(id));
}

async function remember(bundle: LiveCityBundle, city: CityResult) {
  await saveJson(keyCity(bundle.destination.id), bundle);
  const index = (await savedLiveCities()).filter((e) => e.id !== city.id);
  index.unshift({ id: city.id, label: city.label, fetchedAt: bundle.fetchedAt, city });
  for (const old of index.splice(LIVE_TUNING.maxSavedCities)) await removeKey(keyCity(old.id));
  await saveJson(KEY_INDEX, index);
}

export function isFresh(fetchedAt: string, now = Date.now()): boolean {
  return now - Date.parse(fetchedAt) < LIVE_TUNING.maxAgeDays * 86_400_000;
}

async function timeZoneFor(city: CityResult): Promise<string> {
  try {
    const q = new URLSearchParams({
      latitude: String(city.center.lat),
      longitude: String(city.center.lng),
      timezone: 'auto',
      forecast_days: '1',
      daily: 'sunset',
    });
    const json = await fetchJson<{ timezone?: string }>(`${config.openMeteoBaseUrl}/forecast?${q.toString()}`, {}, 15_000);
    if (json.timezone && json.timezone !== 'GMT') return json.timezone;
  } catch {
    /* fall through */
  }
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

export type Progress = (step: string) => void;

/**
 * Load a city: the saved copy if it is recent (unless `force`), otherwise
 * fresh from the live services. Throws a readable Error if it can't.
 */
export async function prepareLiveCity(city: CityResult, onProgress: Progress = () => {}, force = false): Promise<LiveCityBundle> {
  const saved = await loadSavedCity(city.id);
  if (saved && !force && isFresh(saved.fetchedAt)) return saved;

  try {
    const bundle = await fetchLiveCity(city, onProgress);
    await remember(bundle, city);
    return bundle;
  } catch (e) {
    // No signal or a busy server: an older saved copy is better than nothing.
    if (saved) return saved;
    throw e;
  }
}

async function fetchLiveCity(city: CityResult, onProgress: Progress): Promise<LiveCityBundle> {
  const id = city.id;
  const radius = config.liveRadiusMeters;

  onProgress('Finding the local time zone…');
  const timeZone = await timeZoneFor(city);

  const notes: string[] = [];
  onProgress('Finding sights on OpenStreetMap… (this can take a minute or two; the free servers are often busy)');
  let sights: OsmElement[];
  try {
    sights = await runOverpass(sightsQuery(city.center, radius));
  } catch (e) {
    throw new Error(
      `OpenStreetMap's free place servers are busy right now, so ${city.name} couldn't load. Try again in a few minutes. (${(e as Error).message})`,
    );
  }
  // Neighborhood list and extras don't depend on each other: ask for both at once.
  const areaListP = runOverpass(areasListQuery(city.center, radius), 45_000).then(
    (ok) => ({ ok, err: undefined as unknown }),
    (err: unknown) => ({ ok: [] as OsmElement[], err }),
  );
  onProgress('Finding food, nightlife, stations and neighborhoods…');
  let extras: OsmElement[] = [];
  try {
    extras = await runOverpass(extrasQuery(city.center, radius));
  } catch (e) {
    // Optional: the day can still be planned from the sights.
    notes.push(`Food, nightlife and stations couldn't load: ${(e as Error).message}`);
  }
  const elements = [...sights, ...extras];
  const { items: attractions, wiki } = parseAttractions(elements, id, city.name);
  if (attractions.length < LIVE_TUNING.minAttractions) {
    throw new Error(`Only ${attractions.length} places found near the center of ${city.name} on OpenStreetMap. Try a larger town or city nearby.`);
  }
  const presetPoints = parsePresetPoints(elements, id, city.center, city.name);

  onProgress('Finding neighborhoods…');
  let areas = parseAreas([], id, city.name);
  try {
    const listRes = await areaListP;
    if (listRes.err) throw listRes.err;
    const list = listRes.ok;
    const ids = pickAreaIds(list);
    if (!ids.length) {
      const levels = [...new Set(list.map((e) => e.tags?.place ?? `admin_level ${e.tags?.admin_level}`))].join(', ');
      notes.push(`No usable neighborhood outlines on OpenStreetMap near the center (found ${list.length}: ${levels || 'none'}).`);
    } else {
      const geo = await runOverpass(areasGeometryQuery(ids), 60_000);
      areas = parseAreas(geo, id, city.name);
      if (!areas.items.length) notes.push(`Neighborhood outlines came back incomplete (${geo.length} areas, none closed). ${describeAreas(geo)}`);
    }
  } catch (e) {
    // Neighborhoods are optional.
    notes.push(`Neighborhoods couldn't load: ${(e as Error).message}`);
  }

  onProgress('Adding descriptions and photos from Wikipedia…');
  const refs = new Map([...wiki, ...areas.wiki]);
  if (city.wikipedia) refs.set(id, { wikipedia: city.wikipedia });
  const summaries = await wikiSummaries(refs);
  for (const a of attractions) {
    const s = summaries.get(a.id);
    if (!s) continue;
    // Only English text replaces the generic line; other languages still give a photo.
    if (s.lang === 'en') a.description = s.extract;
    if (s.thumbnail) {
      a.photoUrl = s.thumbnail;
      a.photoCredit = 'Image via Wikipedia';
    }
    a.source = { ...a.source, kind: 'osm-overpass' };
  }
  for (const f of areas.items) {
    const s = summaries.get(f.properties.id);
    if (s?.lang === 'en') f.properties.description = s.extract;
  }

  // Which neighborhood each place sits in, and which areas have sights.
  for (const a of attractions) {
    const f = areas.items.find((n) => pointInArea(a.location, n.geometry));
    if (f) a.neighborhoodId = f.properties.id;
  }
  for (const f of areas.items) {
    const n = attractions.filter((a) => a.neighborhoodId === f.properties.id && a.categories[0] !== 'food').length;
    f.properties.interesting = n >= 3;
  }

  const destination: Destination = {
    id,
    name: city.name,
    country: city.country,
    kind: 'other',
    timeZone,
    currency: '',
    center: city.center,
    bbox: city.bbox,
    defaultZoom: 14,
    presetPoints,
    summary: summaries.get(id)?.lang === 'en' ? summaries.get(id)!.extract : `${city.label}. Places from OpenStreetMap.`,
    sampleData: false,
    origin: 'osm',
    osmRef: city.osmRef,
  };
  return {
    destination,
    attractions,
    neighborhoods: {
      type: 'FeatureCollection',
      metadata: {
        destinationId: id,
        sampleData: false,
        notice: LIVE_DISCLAIMER,
        disclaimer:
          'Area outlines come from OpenStreetMap. No safety guidance has been checked for them, and none is ever based on demographic data. Conditions change: check current local advice and use your own judgment.',
      },
      features: areas.items,
    },
    fetchedAt: new Date().toISOString(),
    notes,
  };
}
