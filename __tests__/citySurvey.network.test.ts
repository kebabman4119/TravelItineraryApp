import { fetchStreetRoute } from '../src/services/streetRoutes';
import { haversineMeters } from '../src/core/geo';
/**
 * Hits the real services (Nominatim, Overpass, Wikipedia, Open-Meteo). Not part
 * of `npm test`; run it with `npm run test:network` when you have a connection.
 */
import { isChainName } from '../src/core/chains';
import { loadSavedCity, prepareLiveCity, waitForEnrichment } from '../src/data/sources/live/liveCity';
import { searchCities } from '../src/data/sources/live/nominatim';

jest.setTimeout(1_800_000);

/**
 * The jest-expo preset swaps `fetch` for a stub, so this test brings its own:
 * a tiny fetch on Node's https module (enough for GET/POST + text()).
 */
function nodeFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const https = require('node:https') as typeof import('node:https');
  return new Promise((resolve, reject) => {
    const u = new URL(String(input));
    const req = https.request(
      u,
      { method: init.method ?? 'GET', headers: { 'User-Agent': 'TravelItineraryApp/0.1 (network test)', ...(init.headers as Record<string, string>) } },
      (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (c: string) => (data += c));
        res.on('end', () =>
          resolve({ ok: (res.statusCode ?? 0) < 400, status: res.statusCode ?? 0, text: async () => data, json: async () => JSON.parse(data) } as Response),
        );
      },
    );
    req.on('error', reject);
    init.signal?.addEventListener('abort', () => req.destroy(new Error('aborted')));
    if (typeof init.body === 'string') req.write(init.body);
    req.end();
  });
}
global.fetch = nodeFetch as typeof fetch;


// Cities to survey. Override with SURVEY="Name, Country;Name, Country".
const CITIES = (process.env.SURVEY ?? 'Bristol, United Kingdom;Portland, Oregon;Lyon, France;Ghent, Belgium;Osaka, Japan;Bangkok, Thailand').split(';');

it('surveys several cities', async () => {
  const rows: unknown[] = [];
  for (const q of CITIES) {
    const row: Record<string, unknown> = { query: q };
    try {
      const [c] = await searchCities(q);
      row.searchCenter = c.center;
      const t0 = Date.now();
      await prepareLiveCity(c, () => undefined, true);
      await waitForEnrichment(c.id);
      const b = (await loadSavedCity(c.id))!;
      const d = (a: { lat: number; lng: number }, e: { lat: number; lng: number }) => Math.round(haversineMeters(a, e));
      row.usedCenter = b.destination.center;
      row.centerShiftMeters = d(c.center, b.destination.center);
      row.seconds = Math.round((Date.now() - t0) / 1000);
      row.places = b.attractions.length;
      const food = b.attractions.filter((a) => a.categories.includes('food' as never));
      row.chainsInFood = b.attractions.filter((a) => isChainName(a.name)).length;
      row.foodCount = food.length;
      const feats = b.neighborhoods.features;
      row.areas = feats.length;
      row.areaSample = feats.slice(0, 5).map((f) => f.properties.name);
      row.cautionCounts = feats.reduce<Record<string, number>>((m, f) => ((m[f.properties.cautionLevel] = (m[f.properties.cautionLevel] ?? 0) + 1), m), {});
      row.pending = b.pending ?? [];
      row.notes = b.notes ?? [];
    } catch (e) {
      row.error = String(e);
    }
    rows.push(row);
  }
  // eslint-disable-next-line no-console
  console.log(JSON.stringify(rows, null, 1));
});
