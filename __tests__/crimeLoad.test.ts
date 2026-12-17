import { applyCrime, CRIME_PACING, crimeUrl, hasPoliceData, loadCrime } from '../src/data/sources/live/crime';
import { finishAreaText } from '../src/data/sources/live/liveCity';
import { validateNeighborhoods } from '../src/data/validateSeed';
import type { Attraction, Destination, NeighborhoodFeature } from '../src/core/types';

const square = (i: number): NeighborhoodFeature => {
  const x = -0.2 + i * 0.03;
  return {
    type: 'Feature',
    geometry: { type: 'Polygon', coordinates: [[[x, 51.5], [x + 0.02, 51.5], [x + 0.02, 51.52], [x, 51.52], [x, 51.5]]] },
    properties: {
      id: `osm-r1:a${i}`, destinationId: 'osm-r1', name: `Area ${i}`, character: 'District of Testford',
      description: 'Area outline from OpenStreetMap.', tags: [], visitorStatus: 'unknown', cautionLevel: 'unknown',
      cautionReason: 'No cited safety source for this area yet. Check local advice.', statusNote: 'Live area.', statusSources: [], interesting: false, verified: false,
    },
  };
};

CRIME_PACING.retryWaitMs = 1;
CRIME_PACING.gapMs = 0;

// Area 0 is the hot spot; the others are quiet.
function fakePolice(failArea?: number) {
  global.fetch = jest.fn(async (url: string) => {
    const u = String(url);
    if (u.endsWith('crime-last-updated')) return { ok: true, status: 200, text: async () => JSON.stringify({ date: '2025-10-01' }) };
    const lat0 = Number(u.match(/poly=([\d.-]+),([\d.-]+)/)![2]); // lng of first vertex
    const i = Math.round((lat0 + 0.2) / 0.03);
    if (i === failArea) return { ok: false, status: 503, text: async () => '' };
    const n = i === 0 ? 120 : 12;
    return { ok: true, status: 200, text: async () => JSON.stringify(Array.from({ length: n }, () => ({}))) };
  }) as never;
}

it('only UK is covered', () => {
  expect(hasPoliceData('United Kingdom')).toBe(true);
  expect(hasPoliceData('Portugal')).toBe(false);
  expect(crimeUrl('robbery', '1,2:3,4', '2025-10')).toBe('https://data.police.uk/api/crimes-street/robbery?poly=1,2:3,4&date=2025-10');
});

it('rates areas from police counts, cites the source, and passes the validator', async () => {
  fakePolice();
  const areas = [0, 1, 2, 3, 4, 5, 6].map(square);
  const r = (await loadCrime(areas))!;
  expect(r.period).toBe('2025-09 and 2025-10');
  expect(r.ratings.get('osm-r1:a0')!.level).toBe('elevated');
  expect(r.ratings.get('osm-r1:a3')!.level).toBe('low');
  applyCrime(areas, r, 'Testford', '2025-12-16');
  const hot = areas[0].properties;
  expect(hot.cautionLevel).toBe('elevated');
  expect(hot.visitorStatus).toBe('fine'); // never "avoid": crime counts never change routing
  expect(hot.statusSources[0]).toMatchObject({ url: 'https://data.police.uk/', accessed: '2025-12-16' });
  expect(hot.statusNote).toMatch(/busy areas record more/i);
  const d = { id: 'osm-r1', bbox: [-1, 50, 1, 52] } as unknown as Destination;
  const errs = validateNeighborhoods(d, { type: 'FeatureCollection', metadata: { destinationId: 'osm-r1', sampleData: false, notice: '', disclaimer: 'Conditions change.' }, features: areas });
  expect(errs).toEqual([]);
});

it('skips an area whose request fails and still rates the rest', async () => {
  fakePolice(2);
  const areas = [0, 1, 2, 3, 4, 5, 6].map(square);
  const r = (await loadCrime(areas))!;
  expect(r.ratings.has('osm-r1:a2')).toBe(false);
  expect(r.ratings.size).toBe(6);
  applyCrime(areas, r, 'Testford');
  expect(areas[2].properties.cautionLevel).toBe('unknown');
});

it('gives no rating when there are too few areas', async () => {
  fakePolice();
  expect(await loadCrime([0, 1].map(square))).toBeUndefined();
});

it('writes a true description for areas with no Wikipedia text', () => {
  const areas = [square(0), square(1)];
  const attractions = [1, 2, 3, 4].map((n) => ({ id: `p${n}`, name: `Place ${n}`, categories: ['culture'], neighborhoodId: 'osm-r1:a0' })) as unknown as Attraction[];
  finishAreaText(areas, attractions, 'Testford');
  expect(areas[0].properties.description).toBe('Area 0 is a district of Testford. Places to see here include Place 1, Place 2, Place 3 and 1 more.');
  expect(areas[1].properties.description).toMatch(/None of the places in this app are inside it/);
});
