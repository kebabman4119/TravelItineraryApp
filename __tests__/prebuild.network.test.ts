/**
 * Downloads popular cities ahead of time and writes them into src/data/prebuilt,
 * so the app can ship them. Needs a working connection to OpenStreetMap, so it is
 * not part of `npm test`. Run:  npm run prebuild:cities
 * Optional: PREBUILD_ONLY="Toronto,Porto"  PREBUILD_FORCE=1
 * Cities that already have a file are skipped unless PREBUILD_FORCE is set.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { loadSavedCity, prepareLiveCity, waitForEnrichment } from '../src/data/sources/live/liveCity';
import { searchCities, type CityResult } from '../src/data/sources/live/nominatim';
import { isFindingPhotos, loadDestinationData, waitForPhotos } from '../src/data/sources';
import { PREBUILT } from '../src/data/prebuilt';
import { politeFetch } from '../testing/curlFetch';

jest.setTimeout(6 * 3600_000);

const CITIES = [
  'Toronto, Canada', 'New York City, United States', 'London, United Kingdom', 'Paris, France',
  'Rome, Italy', 'Barcelona, Spain', 'Madrid, Spain', 'Porto, Portugal', 'Amsterdam, Netherlands',
  'Berlin, Germany', 'Prague, Czechia', 'Vienna, Austria', 'Istanbul, Turkey', 'Tokyo, Japan',
  'Kyoto, Japan', 'Seoul, South Korea', 'Bangkok, Thailand', 'Singapore', 'Sydney, Australia',
  'Mexico City, Mexico', 'San Francisco, United States', 'Chicago, United States', 'Vancouver, Canada',
  'Montreal, Canada',
];

const dir = path.join(__dirname, '..', 'src', 'data', 'prebuilt');

function nodeFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const https = require('node:https') as typeof import('node:https');
  return new Promise((resolve, reject) => {
    const u = new URL(String(input));
    const req = https.request(
      u,
      { method: init.method ?? 'GET', headers: { 'User-Agent': 'TravelItineraryApp/0.1 (prebuild script)', ...(init.headers as Record<string, string>) } },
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
// PREBUILD_CURL=1: go through curl (needed behind an HTTPS proxy, e.g. in a cloud container).
global.fetch = (process.env.PREBUILD_CURL ? politeFetch : nodeFetch) as typeof fetch;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function writeIndex() {
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  const entries = files.map((f) => {
    const { city } = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as { city: CityResult };
    return `  { city: ${JSON.stringify(city)}, load: () => (require('./${f}') as { bundle: LiveCityBundle }).bundle },`;
  });
  const file = path.join(dir, 'index.ts');
  const src = fs.readFileSync(file, 'utf8');
  const out = src.replace(
    /\/\/ BEGIN GENERATED[\s\S]*\/\/ END GENERATED/,
    `// BEGIN GENERATED\n/* eslint-disable @typescript-eslint/no-require-imports */\nexport const PREBUILT: PrebuiltCity[] = [\n${entries.join('\n')}\n];\n// END GENERATED`,
  );
  fs.writeFileSync(file, out);
}

it('downloads the popular cities', async () => {
  const only = process.env.PREBUILD_ONLY?.split(",").map((s: string) => s.trim().toLowerCase());
  const force = !!process.env.PREBUILD_FORCE;
  const report: string[] = [];
  // eslint-disable-next-line no-console
  const note = (line: string) => (report.push(line), process.stderr.write(line + '\n'));
  for (const name of CITIES) {
    if (only && !only.some((o: string) => name.toLowerCase().startsWith(o))) continue;
    let ok = false;
    for (let attempt = 1; attempt <= 4 && !ok; attempt++) {
      try {
        // Cities already shipped keep their search result, so a refresh needs no Nominatim.
        const known = PREBUILT.find((p) => name.toLowerCase().startsWith(p.city.name.toLowerCase()) || p.city.label.toLowerCase().startsWith(name.toLowerCase()))?.city;
        if (!known) await sleep(1500); // Nominatim: at most one request per second
        const city = known ?? (await searchCities(name))[0];
        if (!city) throw new Error('no search result');
        const file = path.join(dir, `${city.id}.json`);
        if (!force && fs.existsSync(file)) {
          note(`${name}: already there`);
          ok = true;
          break;
        }
        await prepareLiveCity(city, () => {}, true);
        await waitForEnrichment(city.id);
        let bundle = (await loadSavedCity(city.id))!;
        // Bake the background photo and description lookups into the shipped copy, so it has them offline.
        await loadDestinationData(city.id);
        for (let i = 0; i < 20 && isFindingPhotos(city.id); i++) await waitForPhotos(city.id);
        bundle = { ...bundle, attractions: (await loadDestinationData(city.id)).attractions };
        // Without Open-Meteo (blocked in some build environments) the time zone falls back to this machine's: keep the shipped one.
        const shippedTz = PREBUILT.find((p) => p.city.id === city.id)?.load().destination.timeZone;
        if (shippedTz && bundle.destination.timeZone === Intl.DateTimeFormat().resolvedOptions().timeZone) bundle = { ...bundle, destination: { ...bundle.destination, timeZone: shippedTz } };
        if (bundle.pending?.length || bundle.neighborhoods.features.length === 0) throw new Error(`incomplete (pending: ${bundle.pending?.join(',') ?? 'none'}, areas: ${bundle.neighborhoods.features.length})`);
        fs.writeFileSync(file, JSON.stringify({ city, bundle }));
        note(`${name}: ok, ${bundle.attractions.length} places, ${bundle.neighborhoods.features.length} areas, ${Math.round(JSON.stringify(bundle).length / 1024)} KB`);
        ok = true;
      } catch (e) {
        note(`${name}: attempt ${attempt} failed: ${(e as Error).message}`);
        await sleep(30_000 * attempt);
      }
    }
    writeIndex();
  }
  // eslint-disable-next-line no-console
  console.log(report.join('\n'));
});
