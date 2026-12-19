/**
 * Times the Overpass queries one at a time against the configured servers, so
 * slow ones can be spotted and tuned. Not part of `npm test`; run:
 *   npm run test:network -- overpassBench
 */
import { boxAround, foodQuery, presetsQuery, sightsQuery } from '../src/data/sources/live/overpass';

jest.setTimeout(600_000);

function nodeFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const https = require('node:https') as typeof import('node:https');
  return new Promise((resolve, reject) => {
    const req = https.request(new URL(String(input)), { method: init.method ?? 'GET', headers: { 'User-Agent': 'TravelItineraryApp/0.1 (benchmark)', ...(init.headers as Record<string, string>) } }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (c: string) => (data += c));
      res.on('end', () => resolve({ ok: (res.statusCode ?? 0) < 400, status: res.statusCode ?? 0, text: async () => data } as unknown as Response));
    });
    req.on('error', reject);
    if (typeof init.body === 'string') req.write(init.body);
    req.end();
  });
}

const C = { lat: 41.1494, lng: -8.6108 };
const R = 3500;
const box = boxAround(C, R);

/** Same sights, but nodes and ways only (no relations). */
const sightsNoRelations = sightsQuery(C, R).replace(/nwr\[/g, 'nw[');
/** Only the clauses that are tag-indexed by key (tourism, historic), nothing else. */
const sightsCore = `[out:json][timeout:30][bbox:${box}];
(nw["tourism"~"^(attraction|museum|gallery|viewpoint)$"]["name"]; nw["historic"~"^(castle|monument|ruins|fort|palace|tower|church|monastery)$"]["name"];);
out tags center;`;

const VARIANTS: [string, string][] = [
  ['sights (current)', sightsQuery(C, R)],
  ['sights without relations (nw)', sightsNoRelations],
  ['sights core only', sightsCore],
  ['start points', presetsQuery(C, R)],
  ['food and bars', foodQuery(C, R)],
];

const SERVERS = [
  'https://ovp.dresel.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.vk.com/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter',
];

it('times each query on each server', async () => {
  global.fetch = nodeFetch as typeof fetch;
  const rows: string[] = [];
  for (const server of SERVERS) {
    for (const [name, q] of VARIANTS) {
      const t0 = Date.now();
      let result: string;
      try {
        const res = await fetch(server, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `data=${encodeURIComponent(q)}` });
        const text = await res.text();
        try {
          result = `${JSON.parse(text).elements?.length ?? 0} elements`;
        } catch {
          result = `HTTP ${res.status}, not JSON`;
        }
      } catch (e) {
        result = `error: ${(e as Error).message}`;
      }
      rows.push(`${new URL(server).host} | ${name} | ${((Date.now() - t0) / 1000).toFixed(1)} s | ${result}`);
    }
  }
  // eslint-disable-next-line no-console
  console.log(rows.join('\n'));
});
