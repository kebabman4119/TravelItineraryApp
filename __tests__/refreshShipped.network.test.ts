/**
 * Refreshes the photos and card text of the cities shipped with the app, without
 * reloading them from scratch: one small Overpass query per city for the tags of
 * its places (for lines built from map details, Wikidata ids and Commons
 * categories), then Wikipedia/Wikidata text and the background photo lookups,
 * baked into the shipped file so a phone has them offline. Places, hours and
 * neighborhoods stay as they are. Needs a connection, so it isn't part of `npm test`.
 * Run:  npx jest --runInBand --testPathIgnorePatterns /node_modules/ --testPathPatterns refreshShipped.network
 * Optional: REFRESH_ONLY="Porto,Barcelona"
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { hasRealDescription, withArea } from '../src/core/describe';
import type { Attraction } from '../src/core/types';
import { PREBUILT } from '../src/data/prebuilt';
import { isFindingPhotos, waitForPhotos, withPhotos } from '../src/data/sources/photos';
import { applyWikiText, type LiveCityBundle } from '../src/data/sources/live/liveCity';
import { classify, runOverpass, tagsByIdQuery, textFields, type OsmElement, type WikiRef } from '../src/data/sources/live/overpass';
import { wikiSummaries } from '../src/data/sources/live/wikipedia';
import { commonsPhoto } from '../src/core/photos';
import { politeFetch } from '../testing/curlFetch';

jest.setTimeout(4 * 3600_000);
global.fetch = politeFetch as typeof fetch;

const dir = path.join(__dirname, '..', 'src', 'data', 'prebuilt');
const pct = (xs: Attraction[], f: (a: Attraction) => boolean) => `${Math.round((100 * xs.filter(f).length) / Math.max(1, xs.length))}%`;
const summary = (xs: Attraction[]) => `photo ${pct(xs, (a) => !!a.photoUrl)}, real text ${pct(xs, hasRealDescription)}, neither ${pct(xs, (a) => !a.photoUrl && !hasRealDescription(a))}`;

it('refreshes shipped cities', async () => {
  const only = process.env.REFRESH_ONLY?.split(',').map((s: string) => s.trim().toLowerCase());
  for (const p of PREBUILT) {
    if (only && !only.includes(p.city.name.toLowerCase())) continue;
    const file = path.join(dir, `${p.city.id}.json`);
    const { city, bundle } = JSON.parse(fs.readFileSync(file, 'utf8')) as { city: unknown; bundle: LiveCityBundle };
    const before = summary(bundle.attractions);
    const cityName = bundle.destination.name;
    let elements: OsmElement[];
    try {
      elements = await runOverpass(tagsByIdQuery(bundle.attractions.map((a) => a.source.ref ?? '').filter(Boolean)), 90_000);
    } catch (e) {
      process.stderr.write(`${cityName}: Overpass failed (${(e as Error).message}), skipped\n`);
      continue;
    }
    const tagsOf = new Map(elements.map((e) => [`${e.type}/${e.id}`, e.tags ?? {}]));
    const refs = new Map<string, WikiRef>();
    let attractions: Attraction[] = bundle.attractions.map((a) => {
      const tags = tagsOf.get(a.source.ref ?? '');
      const kind = tags && classify(tags);
      if (!tags || !kind) return a;
      if (tags.wikipedia || tags.wikidata) refs.set(a.id, { wikipedia: tags.wikipedia, wikidata: tags.wikidata });
      const fresh = textFields(tags, kind, cityName, a.source.ref!);
      const photo = !a.photoUrl ? commonsPhoto(tags) : undefined;
      return {
        ...a,
        facts: fresh.facts,
        wikidata: fresh.wikidata,
        commonsCategory: fresh.commonsCategory,
        // Keep real text that's already there; replace the old generic line.
        ...(hasRealDescription(a) ? {} : { description: fresh.description, descriptionSource: fresh.descriptionSource }),
        ...(photo ? { photoUrl: photo.url, photoCredit: photo.credit, photoPage: photo.page } : {}),
      };
    });
    const wdText = new Map<string, string>();
    applyWikiText(attractions, await wikiSummaries(refs, wdText), wdText);
    const areaName = new Map(bundle.neighborhoods.features.map((f) => [f.properties.id, f.properties.name]));
    for (const a of attractions) a.description = withArea(a, a.neighborhoodId ? areaName.get(a.neighborhoodId) : undefined, cityName);

    const dest = bundle.destination;
    await withPhotos(dest, attractions);
    for (let i = 0; i < 30 && isFindingPhotos(dest.id); i++) await waitForPhotos(dest.id);
    attractions = await withPhotos(dest, attractions);

    fs.writeFileSync(file, JSON.stringify({ city, bundle: { ...bundle, attractions } }));
    process.stderr.write(`${cityName}: ${elements.length}/${bundle.attractions.length} tagged. Before: ${before}. After: ${summary(attractions)}\n`);
  }
});
