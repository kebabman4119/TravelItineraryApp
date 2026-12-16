/**
 * Hits the real services (Nominatim, Overpass, Wikipedia, Open-Meteo). Not part
 * of `npm test`; run it with `npm run test:network` when you have a connection.
 */
import { prepareLiveCity } from '../src/data/sources/live/liveCity';
import { searchCities } from '../src/data/sources/live/nominatim';

jest.setTimeout(300_000);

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

it('finds Porto and loads its places, neighborhoods and descriptions', async () => {
  const [porto] = await searchCities('Porto, Portugal');
  expect(porto.name).toMatch(/Porto/);
  const steps: string[] = [];
  const b = await prepareLiveCity(porto, (s) => steps.push(s), true);
  const withPhoto = b.attractions.filter((a) => a.photoUrl).length;
  const withWiki = b.attractions.filter((a) => !a.description.includes('Listed on OpenStreetMap')).length;
  const knownHours = b.attractions.filter((a) => !a.hours.unknown).length;
  const cats = [...new Set(b.attractions.map((a) => a.categories[0]))];
  // eslint-disable-next-line no-console
  console.log(
    JSON.stringify(
      {
        timeZone: b.destination.timeZone,
        attractions: b.attractions.length,
        withWikipediaText: withWiki,
        withPhoto,
        knownHours,
        categories: cats,
        presets: b.destination.presetPoints.map((p) => `${p.kind}: ${p.name}`),
        neighborhoods: b.neighborhoods.features.map((f) => f.properties.name),
        sample: b.attractions.slice(0, 5).map((a) => `${a.name} — ${a.description.slice(0, 80)}`),
        notes: b.notes,
        bytes: JSON.stringify(b).length,
      },
      null,
      2,
    ),
  );
  expect(b.destination.timeZone).toBe('Europe/Lisbon');
  expect(b.attractions.length).toBeGreaterThanOrEqual(20);
  expect(withWiki).toBeGreaterThan(5);
});
