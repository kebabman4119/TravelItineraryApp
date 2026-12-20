import { countsUrl, CRIME_PORTALS, daysBefore, parseCounts, portalFor, tally } from '../src/core/crimePortals';
import { applyCrime, hasCrimeData, loadPortalCrime, ratedByCrimeSource } from '../src/data/sources/live/crime';
import { needsCrime, needsSafety, type LiveCityBundle } from '../src/data/sources/live/liveCity';
import { liveNeighborhoodSource } from '../src/data/sources/live';
import { candidateTitles, keepDistricts } from '../src/data/sources/live/safetyGuide';
import { applyGuide, cityLine } from '../src/core/safetyGuide';
import { saveJson, loadJson } from '../src/services/storage';
import type { Destination, NeighborhoodFeature } from '../src/core/types';

const chicago = CRIME_PORTALS.find((p) => p.id === 'chicago')!;

// Seven ~1 km squares in central Chicago, side by side.
const square = (i: number): NeighborhoodFeature => {
  const x = -87.70 + i * 0.012;
  return {
    type: 'Feature',
    geometry: { type: 'Polygon', coordinates: [[[x, 41.87], [x + 0.01, 41.87], [x + 0.01, 41.88], [x, 41.88], [x, 41.87]]] },
    properties: {
      id: `osm-r122604:a${i}`, destinationId: 'osm-r122604', name: `Area ${i}`, character: 'District of Chicago',
      description: 'Area outline from OpenStreetMap.', tags: [], visitorStatus: 'unknown', cautionLevel: 'unknown',
      cautionReason: 'No cited safety source for this area yet. Check local advice.', statusNote: 'Live area.', statusSources: [], interesting: false, verified: false,
    },
  };
};
const mid = (i: number) => ({ latitude: '41.875', longitude: String(-87.70 + i * 0.012 + 0.005) });

/** A fake portal: area 0 is the hot spot, area 6 has no incidents at all (outside the police limits). */
function fakePortal(rows?: unknown[]) {
  const calls: string[] = [];
  global.fetch = jest.fn(async (url: string) => {
    const u = decodeURIComponent(String(url));
    calls.push(u);
    if (u.includes('max(')) return { ok: true, status: 200, text: async () => JSON.stringify([{ latest: '2026-12-12T00:00:00.000' }]) };
    const out = rows ?? [0, 1, 2, 3, 4, 5].flatMap((i) => [{ ...mid(i), n: String(i === 0 ? 90 : 10) }]);
    return { ok: true, status: 200, text: async () => JSON.stringify(out) };
  }) as never;
  return calls;
}

it('matches cities to portals by their center', () => {
  expect(portalFor({ lat: 41.8755, lng: -87.6244 })?.id).toBe('chicago');
  expect(portalFor({ lat: 40.758, lng: -73.9855 })?.id).toBe('new-york');
  expect(portalFor({ lat: 37.7793, lng: -122.4193 })?.id).toBe('san-francisco');
  expect(portalFor({ lat: 34.0537, lng: -118.2428 })?.id).toBe('los-angeles');
  expect(portalFor({ lat: 47.6062, lng: -122.3321 })?.id).toBe('seattle');
  expect(portalFor({ lat: 38.7223, lng: -9.1393 })).toBeUndefined(); // Lisbon
  expect(hasCrimeData({ country: 'United Kingdom', center: { lat: 51.5, lng: -0.12 } })).toBe(true);
  expect(hasCrimeData({ country: 'United States', center: { lat: 41.8755, lng: -87.6244 } })).toBe(true);
  expect(hasCrimeData({ country: 'United States', center: { lat: 29.95, lng: -90.07 } })).toBe(false); // New Orleans: no portal yet
});

it('asks for counts of the same kinds of incident in a box and period', () => {
  const u = decodeURIComponent(countsUrl(chicago, [-87.7, 41.8, -87.6, 41.9], '2026-09-13T00:00:00', '2026-12-12T00:00:00').replace(/\+/g, ' '));
  expect(u).toContain('https://data.cityofchicago.org/resource/ijzp-q8t2.json?');
  expect(u).toContain("date >= '2026-09-13T00:00:00'");
  expect(u).toContain('latitude::number between 41.80000 and 41.90000');
  expect(u).toContain("'ROBBERY'");
  expect(u).toContain('$group=latitude, longitude');
  expect(daysBefore('2026-12-12T00:00:00.000', 90)).toBe('2026-09-13T00:00:00');
});

it('sorts points into areas and drops rows without coordinates', () => {
  const pts = parseCounts(chicago, [{ ...mid(0), n: '3' }, { latitude: '0', longitude: '0', n: '5' }, { latitude: 'REDACTED', longitude: 'x', n: '1' }, { ...mid(2), n: '2' }]);
  expect(pts).toHaveLength(2);
  const t = tally(pts, [0, 1, 2].map(square).map((f) => ({ id: f.properties.id, geometry: f.geometry })));
  expect([...t.values()]).toEqual([3, 0, 2]);
});

it('rates areas from a city portal, cites it, and leaves zero-incident areas unrated', async () => {
  fakePortal();
  const areas = [0, 1, 2, 3, 4, 5, 6].map(square);
  const r = (await loadPortalCrime(chicago, areas))!;
  expect(r.period).toBe('2026-09-13 to 2026-12-12');
  expect(r.ratings.get('osm-r122604:a0')!.level).toBe('elevated');
  expect(r.ratings.get('osm-r122604:a3')!.level).toBe('low');
  expect(r.ratings.has('osm-r122604:a6')).toBe(false);
  applyCrime(areas, r, 'Chicago', '2026-12-20');
  const hot = areas[0].properties;
  expect(hot.cautionLevel).toBe('elevated');
  expect(hot.visitorStatus).toBe('fine'); // never "avoid": crime counts never change routing
  expect(hot.statusSources[0]).toMatchObject({ publisher: chicago.publisher, url: 'https://data.cityofchicago.org/d/ijzp-q8t2', accessed: '2026-12-20' });
  expect(hot.statusSources[0].supports).toMatch(/^90 reported incidents of violent crime, robbery and theft from the person/);
  expect(areas[6].properties.cautionLevel).toBe('unknown');
  expect(ratedByCrimeSource(areas[0])).toBe(true);
  expect(ratedByCrimeSource(areas[6])).toBe(false);
});

it('refuses a cut-off answer rather than undercounting', async () => {
  fakePortal(Array.from({ length: 50_000 }, () => ({ ...mid(0), n: '1' })));
  await expect(loadPortalCrime(chicago, [0, 1, 2, 3, 4, 5].map(square))).rejects.toThrow(/too many rows/);
});

it('travel-guide warnings still sit on top of crime numbers', async () => {
  fakePortal();
  const areas = [0, 1, 2, 3, 4, 5].map(square);
  applyCrime(areas, (await loadPortalCrime(chicago, areas))!, 'Chicago');
  expect(areas[3].properties.cautionLevel).toBe('low');
  applyGuide(areas, { main: 'Chicago', pages: [{ title: 'Chicago', text: 'Be careful in Area 3 at night, muggings happen.' }] }, 'Chicago');
  expect(areas[3].properties.cautionLevel).toBe('elevated');
  expect(areas[3].properties.statusSources.map((s) => s.publisher)).toEqual([expect.stringMatching(/^Wikivoyage/), chicago.publisher]);
});

const bundle = (features: NeighborhoodFeature[], extra: Partial<LiveCityBundle> = {}) =>
  ({ destination: { id: 'osm-r122604', center: { lat: 41.8755, lng: -87.6244 } }, attractions: [], neighborhoods: { type: 'FeatureCollection', features }, fetchedAt: '2026-12-17T00:00:00Z', pending: [], ...extra }) as unknown as LiveCityBundle;
const chicagoCity = { id: 'osm-r122604', name: 'Chicago', country: 'United States', label: 'Chicago, Illinois, United States', center: { lat: 41.8755616, lng: -87.6244212 }, bbox: [-87.94, 41.64, -87.52, 42.02], placeType: 'city' } as never;

it('queues the crime check (then the guide again) for cities saved before their portal was added', () => {
  const b = bundle([square(0)], { safetyCheckedAt: '2026-12-19T00:00:00Z' });
  expect(needsCrime(b, chicagoCity)).toBe(true);
  expect(b.pending).toEqual(['crime', 'safety']);
  expect(b.safetyCheckedAt).toBeUndefined();
  expect(needsCrime(b, chicagoCity)).toBe(false); // already queued
  expect(needsCrime(bundle([square(0)], { crimeCheckedAt: '2026-12-20T00:00:00Z' }), chicagoCity)).toBe(false);
  const lisbon = { ...(chicagoCity as object), country: 'Portugal', center: { lat: 38.72, lng: -9.14 } } as never;
  expect(needsCrime(bundle([square(0)]), lisbon)).toBe(false);
});

it('reopening a saved city from "Your cities" queues the checks it is missing', async () => {
  // A Chicago saved before the safety check existed: no safetyCheckedAt, nothing pending.
  global.fetch = jest.fn(async () => new Promise(() => undefined)) as never; // background loading never finishes here
  await saveJson('live:city:osm-r122604', bundle([square(0)]));
  await saveJson('live:index', [{ id: 'osm-r122604', label: 'Chicago', fetchedAt: '2026-12-17T00:00:00Z', city: chicagoCity }]);
  await liveNeighborhoodSource.getNeighborhoods({ id: 'osm-r122604', origin: 'osm' } as Destination);
  const saved = await loadJson<LiveCityBundle>('live:city:osm-r122604');
  expect(saved!.pending).toEqual(['crime', 'safety']);
  const old = bundle([square(0)]);
  expect(needsSafety(old)).toBe(true);
});

describe('Wikivoyage district pages with their own names', () => {
  const near = ['Chicago', 'Loop', 'Near South (Chicago)', 'Chicagoland', 'Near West Side of Chicago', 'Chicago/Somewhere'];
  it('fetches nearby pages too, then keeps only those filed under the city', () => {
    expect(candidateTitles(near, 'Chicago')).toEqual(['Chicago', 'Chicago/Somewhere', 'Loop', 'Near South (Chicago)', 'Chicagoland', 'Near West Side of Chicago']);
    expect(candidateTitles(['Sintra'], 'Lisbon')).toEqual([]);
    const pages = [
      { title: 'Chicago', text: '{{IsPartOf|Chicagoland}}' },
      { title: 'Loop', text: '{{guidedistrict}}\n{{IsPartOf|Chicago}}' },
      { title: 'Chicagoland', text: '{{IsPartOf|Illinois}}' },
      { title: 'Near West Side of Chicago', text: '{{IsPartOf| Chicago }}' },
      { title: 'Chicago/Somewhere', text: '' },
    ];
    expect(keepDistricts(pages, 'Chicago').map((p) => p.title)).toEqual(['Chicago', 'Loop', 'Near West Side of Chicago', 'Chicago/Somewhere']);
  });
  it('quotes the city page, not a district, as the city-wide line', () => {
    const guide = { main: 'Chicago', pages: [{ title: 'Loop', text: 'The Loop is safe in the daytime.' }, { title: 'Chicago', text: 'Chicago is generally safe for visitors.' }] };
    expect(cityLine(guide)).toBe('Chicago is generally safe for visitors.');
    expect(cityLine({ main: 'Chicago', pages: [{ title: 'Loop', text: 'The Loop is safe in the daytime.' }] })).toBeUndefined();
  });
});
