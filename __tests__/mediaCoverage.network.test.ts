/**
 * How many places in a real city end up with a photo and a real description.
 * Needs a connection to OpenStreetMap and Wikimedia, so it isn't part of `npm test`.
 * Run:  npx jest --testPathIgnorePatterns /node_modules/ --runInBand --testPathPatterns mediaCoverage.network
 * Optional: COVERAGE_SHIPPED=1  COVERAGE_CITIES="Porto,Barcelona"  COVERAGE_OUT=/tmp/coverage.json
 * Uses curl for requests, so it works behind an HTTPS proxy.
 */
import { execFile } from 'node:child_process';
import * as fs from 'node:fs';
import { PREBUILT } from '../src/data/prebuilt';
import { prepareLiveCity, waitForEnrichment } from '../src/data/sources/live/liveCity';
import { loadDestinationData, waitForPhotos, isFindingPhotos } from '../src/data/sources';
import type { Attraction } from '../src/core/types';

jest.setTimeout(30 * 60_000);

/** Wikimedia limits busy shared addresses: space requests out and wait on 429. */
let lastWiki = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function politeFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const wiki = /wiki(pedia|data|voyage|media)\.org/.test(String(input));
  for (let attempt = 0; ; attempt++) {
    if (wiki) {
      const wait = lastWiki + 350 - Date.now();
      lastWiki = Math.max(Date.now(), lastWiki + 350);
      if (wait > 0) await sleep(wait);
    }
    const r = await curlFetch(input, init);
    if (r.status !== 429 || attempt >= 4) return r;
    await sleep(5_000 * (attempt + 1));
  }
}

function curlFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const args = ['-s', '-L', '-m', '60', '-w', '\n%{http_code}', '-X', init.method ?? 'GET'];
  for (const [k, v] of Object.entries((init.headers as Record<string, string>) ?? {})) args.push('-H', `${k}: ${v}`);
  if (typeof init.body === 'string') args.push('--data-binary', init.body);
  args.push(String(input));
  return new Promise((resolve, reject) => {
    const child = execFile('curl', args, { maxBuffer: 64 * 1024 * 1024 }, (err, stdout) => {
      if (err && !stdout) return reject(err);
      const cut = stdout.lastIndexOf('\n');
      const status = Number(stdout.slice(cut + 1)) || 0;
      const body = stdout.slice(0, cut);
      if (!status) return reject(new Error('no answer'));
      resolve({ ok: status < 400, status, text: async () => body, json: async () => JSON.parse(body) } as Response);
    });
    init.signal?.addEventListener('abort', () => child.kill());
  });
}
global.fetch = politeFetch as typeof fetch;

const LEGACY = /Listed on OpenStreetMap/;
const realText = (a: Attraction) => (a.descriptionSource ? a.descriptionSource.kind !== 'osm-facts' : !LEGACY.test(a.description));
const logo = (u?: string) => !!u && /\.svg|logo|coat[_ ]of[_ ]arms|wappen|escudo|_map\.|map[_ ]of|locator|flag[_ ]of|seal/i.test(decodeURIComponent(u));
const photo = (a: Attraction) => !!a.photoUrl && !logo(a.photoUrl);

function stats(xs: Attraction[]) {
  const pct = (n: number) => Math.round((100 * n) / Math.max(1, xs.length));
  const food = xs.filter((a) => a.categories[0] === 'food' || a.categories[0] === 'nightlife');
  const sights = xs.filter((a) => !food.includes(a));
  const by = (g: Attraction[]) => ({ n: g.length, photo: Math.round((100 * g.filter(photo).length) / Math.max(1, g.length)), text: Math.round((100 * g.filter(realText).length) / Math.max(1, g.length)) });
  const sources: Record<string, number> = {};
  for (const a of xs) sources[a.descriptionSource?.kind ?? (realText(a) ? 'legacy-real' : 'legacy-generic')] = (sources[a.descriptionSource?.kind ?? (realText(a) ? 'legacy-real' : 'legacy-generic')] ?? 0) + 1;
  return {
    n: xs.length,
    photo: pct(xs.filter(photo).length),
    logosCountedAsPhoto: xs.filter((a) => logo(a.photoUrl)).length,
    text: pct(xs.filter(realText).length),
    both: pct(xs.filter((a) => photo(a) && realText(a)).length),
    neither: pct(xs.filter((a) => !photo(a) && !realText(a)).length),
    sights: by(sights),
    foodAndDrink: by(food),
    sources,
  };
}

const wanted = (process.env.COVERAGE_CITIES ?? 'Porto,Barcelona,Chicago,Kyoto,Mexico City').split(',').map((s: string) => s.trim());

it('measures photo and description coverage', async () => {
  const out: Record<string, unknown> = {};
  for (const name of wanted) {
    const p = PREBUILT.find((x) => x.city.name === name);
    if (!p) continue;
    const t0 = Date.now();
    try {
      // COVERAGE_SHIPPED=1: the copy shipped with the app (no OpenStreetMap needed), as a phone sees it.
      await prepareLiveCity(p.city, () => {}, !process.env.COVERAGE_SHIPPED);
      await waitForEnrichment(p.city.id);
      let data = await loadDestinationData(p.city.id);
      for (let i = 0; i < 20 && isFindingPhotos(p.city.id); i++) {
        await waitForPhotos(p.city.id);
        data = await loadDestinationData(p.city.id);
      }
      data = await loadDestinationData(p.city.id);
      out[name] = { ...stats(data.attractions), seconds: Math.round((Date.now() - t0) / 1000) };
    } catch (e) {
      out[name] = { error: (e as Error).message };
    }
    console.log(name, JSON.stringify(out[name]));
    if (process.env.COVERAGE_OUT) fs.writeFileSync(process.env.COVERAGE_OUT, JSON.stringify(out, null, 1));
  }
});
