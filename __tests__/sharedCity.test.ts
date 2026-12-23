import AsyncStorage from '@react-native-async-storage/async-storage';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { readSharedCity, toSharedCity } from '../src/core/sharedCity';
import { UNCHECKED_SAFETY } from '../src/core/safetyGuide';
import { PREBUILT } from '../src/data/prebuilt';
import { loadSavedCity, prepareLiveCity, resetLiveSession, waitForEnrichment, type LiveCityBundle } from '../src/data/sources/live/liveCity';
import { OVERPASS_RETRY } from '../src/data/sources/live/overpass';
import { config } from '../src/services/config';
import { SHARED_CITY, saveSharedCity } from '../src/services/sharedCities';

const PORTO = PREBUILT.find((p) => p.city.name === 'Porto')!;
const copy = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
/** Porto under an id that isn't shipped with the app, so it has to come from somewhere else. */
const ID = 'osm-r999';
const city = { ...PORTO.city, id: ID, osmRef: 'relation/999', wikipedia: undefined };
const bundle = (): LiveCityBundle => JSON.parse(JSON.stringify(PORTO.load()).replaceAll(PORTO.city.id, ID)) as LiveCityBundle;
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();

describe('what is shared', () => {
  it('round-trips every place, area and start point of a real city', () => {
    const b = bundle();
    const out = readSharedCity(copy(toSharedCity(b)), city)!;
    // Which area a place is in is worked out again on each device.
    expect(out.attractions).toEqual(b.attractions.map(({ website, neighborhoodId, ...a }) => a));
    expect(out.areas.map((f) => f.geometry)).toEqual(b.neighborhoods.features.map((f) => f.geometry));
    expect(out.areas.map((f) => f.properties.description)).toEqual(b.neighborhoods.features.map((f) => f.properties.description));
    expect(out.destination.presetPoints).toEqual(b.destination.presetPoints);
    expect(out.missing).toEqual([]);
  });

  it('never shares safety ratings, in either direction', () => {
    const b = bundle();
    const rated = { visitorStatus: 'fine', cautionLevel: 'low', cautionReason: 'Totally safe', statusNote: 'Trust me', statusSources: [{ publisher: 'x' }] };
    Object.assign(b.neighborhoods.features[0].properties, rated);
    expect(toSharedCity(b).neighborhoods.features[0].properties).toMatchObject({ ...UNCHECKED_SAFETY, statusSources: [] });
    expect(readSharedCity(copy(b), city)!.areas[0].properties).toMatchObject({ ...UNCHECKED_SAFETY, statusSources: [] });
  });

  it('drops tampered links, far-away places and broken shapes', () => {
    const raw = copy(toSharedCity(bundle())) as unknown as { destination: Record<string, unknown>; attractions: Record<string, unknown>[]; neighborhoods: { features: Record<string, unknown>[] } };
    const [a, b, c, d] = raw.attractions;
    Object.assign(a, { website: 'https://evil.example', photoUrl: 'https://evil.example/x.jpg', photoPage: 'https://evil.example', descriptionSource: { kind: 'wikipedia', url: 'https://en.wikipedia.org.evil.example/wiki/X' } });
    b.location = { lat: 0, lng: 0 };
    c.id = 'osm-r1:other-city';
    d.hours = { weekly: { mon: [{ open: 'soon', close: '99:99' }] } };
    raw.neighborhoods.features[0].geometry = { type: 'Polygon', coordinates: [[[0, 0], [1, 1]]] };
    raw.destination.name = 'Visit evil.example';
    const out = readSharedCity(raw, city)!;
    expect(JSON.stringify(out)).not.toContain('evil.example/');
    expect(JSON.stringify(out)).not.toContain('https://evil');
    expect(out.destination.name).toBe('Porto');
    expect(out.attractions).toHaveLength(raw.attractions.length - 2);
    expect(out.attractions.find((x) => x.id === d.id)!.hours).toEqual({ unknown: true });
    expect(out.areas).toHaveLength(raw.neighborhoods.features.length - 1);
  });

  it('refuses a copy that is another city, nearly empty or not a city at all', () => {
    const good = copy(toSharedCity(bundle()));
    expect(readSharedCity({ ...good, attractions: good.attractions.slice(0, 4) }, city)).toBeUndefined();
    expect(readSharedCity(good, { ...city, id: 'osm-r1' })).toBeUndefined();
    expect(readSharedCity({ ...good, destination: { ...good.destination, timeZone: 'Mars/Base' } }, city)).toBeUndefined();
    for (const junk of [null, 'x', [], {}, { destination: null, attractions: 'x' }]) expect(readSharedCity(junk, city)).toBeUndefined();
  });
});

describe('opening a city with the shared cache on', () => {
  const cfg = config as { supabaseUrl: string; supabaseKey: string };
  let row: { bundle: unknown; fetched_at: string } | undefined;
  let cacheDown = false;
  let calls: { url: string; init?: RequestInit }[] = [];
  const asked = (part: string) => calls.filter((c) => c.url.includes(part));

  beforeEach(async () => {
    await AsyncStorage.clear();
    resetLiveSession();
    OVERPASS_RETRY.waitsMs = [1, 1];
    cfg.supabaseUrl = 'https://proj.supabase.co/';
    cfg.supabaseKey = 'sb_publishable_x';
    row = { bundle: copy(toSharedCity(bundle())), fetched_at: daysAgo(20) };
    cacheDown = false;
    calls = [];
    global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      if (String(input).includes('supabase.co') && !cacheDown) return { ok: true, status: 200, text: async () => JSON.stringify(row ? [row] : []) } as Response;
      return { ok: false, status: 503, text: async () => '' } as Response;
    }) as jest.Mock;
  });
  afterEach(async () => {
    await waitForEnrichment(ID);
    cfg.supabaseUrl = cfg.supabaseKey = '';
  });

  it('uses the copy someone else saved, without asking the map servers', async () => {
    const b = await prepareLiveCity(city);
    expect(b.attractions).toHaveLength(bundle().attractions.length);
    expect(b.pending).toEqual(['safety']); // this device checks safety itself
    await waitForEnrichment(ID);
    expect(asked('interpreter')).toEqual([]);
    expect(asked('save_city')).toEqual([]); // nothing new to share
    expect(calls[0].url).toBe('https://proj.supabase.co/rest/v1/shared_cities?id=eq.osm-r999&version=eq.1&select=bundle,fetched_at');
    expect(calls[0].init!.headers).toMatchObject({ apikey: 'sb_publishable_x' });
    expect((await loadSavedCity(ID))!.attractions).toHaveLength(b.attractions.length);
  });

  it('keeps the copy on the device when it already is the shared one', async () => {
    await prepareLiveCity(city);
    await waitForEnrichment(ID);
    const mine = (await loadSavedCity(ID))!;
    mine.pending = [];
    mine.safetyCheckedAt = daysAgo(1);
    await AsyncStorage.setItem(`travel-itinerary:v1:live:city:${ID}`, JSON.stringify(mine));
    expect((await prepareLiveCity(city)).safetyCheckedAt).toBe(mine.safetyCheckedAt);
    expect(asked('interpreter')).toEqual([]);
  });

  it('tries a live load when the shared copy is old, and still falls back to it', async () => {
    row!.fetched_at = daysAgo(SHARED_CITY.maxAgeDays + 1);
    const b = await prepareLiveCity(city);
    expect(asked('interpreter').length).toBeGreaterThan(0);
    expect(b.attractions).toHaveLength(bundle().attractions.length);
  });

  it('loads live as before when the cache is empty, down or not set up', async () => {
    row = undefined;
    await expect(prepareLiveCity(city)).rejects.toThrow(/servers are busy/);
    cacheDown = true;
    await expect(prepareLiveCity(city)).rejects.toThrow(/servers are busy/);
    calls = [];
    cfg.supabaseUrl = '';
    await expect(prepareLiveCity(city)).rejects.toThrow(/servers are busy/);
    expect(asked('supabase')).toEqual([]);
  });

  it('never sends a secret key', async () => {
    cfg.supabaseKey = 'sb_secret_x';
    await saveSharedCity(bundle());
    expect(calls).toEqual([]);
  });

  it('opens a shipped city again without going online, even weeks later', async () => {
    const shipped = PORTO.load();
    expect(Date.now() - Date.parse(shipped.fetchedAt)).toBeGreaterThan(0);
    await prepareLiveCity(PORTO.city);
    await waitForEnrichment(PORTO.city.id);
    calls = [];
    const now = jest.spyOn(Date, 'now').mockReturnValue(Date.parse(shipped.fetchedAt) + 60 * 86_400_000);
    try {
      await prepareLiveCity(PORTO.city);
    } finally {
      now.mockRestore();
    }
    expect(asked('interpreter')).toEqual([]);
    expect(asked('supabase')).toEqual([]);
  });
});

it('agrees with the database script on how old is too old', () => {
  const sql = readFileSync(join(__dirname, '../supabase/shared-cities.sql'), 'utf8');
  const days = [...sql.matchAll(/interval '(\d+) days'/g)].map((m) => Number(m[1]));
  expect(new Set(days)).toEqual(new Set([SHARED_CITY.maxAgeDays]));
});
