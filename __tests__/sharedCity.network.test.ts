/**
 * The shared city cache against a real project: one device loads a city live and
 * saves it, then a second, empty device opens it. Not part of `npm test`. Set
 * EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY (or fill
 * them in in src/services/config.ts), then run `npm run test:cache`.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { loadSavedCity, prepareLiveCity, resetLiveSession, waitForEnrichment } from '../src/data/sources/live/liveCity';
import type { CityResult } from '../src/data/sources/live/nominatim';
import { politeFetch } from '../testing/curlFetch';

jest.setTimeout(400_000);

const GHENT: CityResult = {
  id: 'osm-r897671', osmRef: 'relation/897671', name: 'Ghent', country: 'Belgium', label: 'Ghent, East Flanders, Belgium',
  center: { lat: 51.0538286, lng: 3.7250121 }, bbox: [3.579762, 50.9795422, 3.849325, 51.1889173], placeType: 'city', wikipedia: 'nl:Gent',
};

it('gives the second device the city the first one loaded', async () => {
  const hosts: string[] = [];
  global.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    hosts.push(new URL(String(input)).host);
    return politeFetch(input, init);
  }) as typeof fetch;
  const open = async () => {
    await AsyncStorage.clear();
    resetLiveSession();
    hosts.length = 0;
    const t0 = Date.now();
    const usable = await prepareLiveCity(GHENT);
    const usableMs = Date.now() - t0;
    const usedMapServers = hosts.some((h) => /overpass|dresel|maps\.vk/.test(h));
    await waitForEnrichment(GHENT.id);
    const fullMs = Date.now() - t0;
    await new Promise((r) => setTimeout(r, 3_000)); // the save runs in the background
    const full = (await loadSavedCity(GHENT.id))!;
    return { usableMs, fullMs, usedMapServers, usable, full };
  };
  const first = await open();
  const second = await open();
  const line = (o: typeof first) => ({
    usableMs: o.usableMs, fullMs: o.fullMs, usedMapServers: o.usedMapServers, placesAtOnce: o.usable.attractions.length,
    areasAtOnce: o.usable.neighborhoods.features.length, pending: o.full.pending, notes: o.full.notes,
    caution: o.full.neighborhoods.features.map((f) => f.properties.cautionLevel).join(','),
  });
  console.log(JSON.stringify({ first: line(first), second: line(second) }, null, 1));
  expect(second.usedMapServers).toBe(false);
  expect(second.usable.attractions.map((a) => a.id).sort()).toEqual(first.full.attractions.map((a) => a.id).sort());
});
