/**
 * Hits the real city open-data portals (and Wikivoyage). Not part of `npm test`;
 * run with `npx jest --testPathIgnorePatterns /node_modules/ --testPathPatterns crimePortals.network`.
 * Checks every portal still answers with the fields core/crimePortals.ts expects,
 * and rates the shipped Chicago and New York neighborhoods for real.
 */
import { CRIME_PORTALS, latestUrl } from '../src/core/crimePortals';
import { applyCrime, loadPortalCrime } from '../src/data/sources/live/crime';
import { applyGuide } from '../src/core/safetyGuide';
import { loadSafetyGuide } from '../src/data/sources/live/safetyGuide';
import { PREBUILT } from '../src/data/prebuilt';
import type { NeighborhoodFeature } from '../src/core/types';
import { politeFetch } from '../testing/curlFetch';

jest.setTimeout(300_000);
beforeAll(() => {
  global.fetch = politeFetch as never;
});

const square = (id: string, lng: number, lat: number, d = 0.01): NeighborhoodFeature => ({
  type: 'Feature',
  geometry: { type: 'Polygon', coordinates: [[[lng, lat], [lng + d, lat], [lng + d, lat + d], [lng, lat + d], [lng, lat]]] },
  properties: {
    id, destinationId: 'x', name: id, character: '', description: '', tags: [], visitorStatus: 'unknown', cautionLevel: 'unknown',
    cautionReason: '', statusNote: '', statusSources: [], interesting: false, verified: false,
  },
});

it.each(CRIME_PORTALS.map((p) => [p.id, p] as const))('%s answers with counts', async (_id, p) => {
  const latest = ((await (await fetch(latestUrl(p))).json()) as { latest?: string }[])[0]?.latest;
  expect(latest).toBeTruthy();
  // A 5x5 grid of ~1 km squares around the bbox middle.
  const cx = (p.bbox[0] + p.bbox[2]) / 2, cy = (p.bbox[1] + p.bbox[3]) / 2;
  const areas = Array.from({ length: 25 }, (_, i) => square(`${p.id}-${i}`, cx - 0.025 + (i % 5) * 0.01, cy - 0.025 + Math.floor(i / 5) * 0.01));
  const r = await loadPortalCrime(p, areas);
  const total = r ? [...r.counts.values()].reduce((a, b) => a + b, 0) : 0;
  console.log(p.id, 'latest', latest, 'areas counted', r?.counts.size, 'incidents', total, 'period', r?.period);
  expect(r).toBeDefined();
});

it.each(['Chicago', 'New York'])('rates shipped %s for real', async (name) => {
  const shipped = PREBUILT.find((c) => c.city.name === name)!;
  const bundle = JSON.parse(JSON.stringify(shipped.load()));
  const areas: NeighborhoodFeature[] = bundle.neighborhoods.features;
  const p = CRIME_PORTALS.find((x) => x.city.startsWith(name))!;
  const r = await loadPortalCrime(p, areas);
  if (r) applyCrime(areas, r, name);
  applyGuide(areas, await loadSafetyGuide(shipped.city.name, shipped.city.center), name);
  for (const f of areas) console.log(name, '|', f.properties.name, '|', f.properties.cautionLevel, '|', f.properties.cautionReason, '|', f.properties.statusSources.map((s) => s.publisher).join(' + '), '|', r?.counts.get(f.properties.id));
  expect(r).toBeDefined();
});
