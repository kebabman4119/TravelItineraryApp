
import { pointInArea } from '../src/core/geo';
import { prepareLiveCity, resetLiveSession, savedLiveCities, startEnrichment, subscribeLiveUpdates, waitForEnrichment } from '../src/data/sources/live/liveCity';
import { parseSearch, searchUrl, type CityResult } from '../src/data/sources/live/nominatim';
import {
  assembleRings,
  areasGeometryQuery,
  areasListQuery,
  boxAround,
  classify,
  foodQuery,
  presetsQuery,
  overpassServers,
  overpassRegion,
  OVERPASS_RETRY,
  resetOverpassPreference,
  parseAreas,
  parseAttractions,
  parsePresetPoints,
  pickAreaIds,
  sightsQuery,
  simplify,
  type OsmElement,
} from '../src/data/sources/live/overpass';
import { cleanExtract, parseExtracts, splitWikipediaTag } from '../src/data/sources/live/wikipedia';
import { destinationCatalog, loadDestinationData, waitForPhotos } from '../src/data/sources';
import { buildItinerary } from '../src/core/scheduler';
import { applySwipe, createProfile } from '../src/core/scoring';
import { validateAttractions, validateDestination, validateNeighborhoods } from '../src/data/validateSeed';

// ---------- fixtures (shapes as returned by the real services) ----------
const NOMINATIM = [
  {
    place_id: 1, osm_type: 'relation', osm_id: 1407, lat: '41.1494512', lon: '-8.6107884', name: 'Porto',
    display_name: 'Porto, Portugal', addresstype: 'city', type: 'administrative',
    boundingbox: ['41.1383', '41.1859', '-8.6913', '-8.5526'],
    address: { city: 'Porto', state: 'Porto', country: 'Portugal', country_code: 'pt' },
    extratags: { wikipedia: 'pt:Porto' },
  },
  { place_id: 2, osm_type: 'relation', osm_id: 1407, lat: '41.1', lon: '-8.6', name: 'Porto' }, // duplicate
  { place_id: 3, osm_type: 'node', osm_id: 77, lat: '-30.0', lon: '-51.2', name: 'Porto Alegre', address: { state: 'Rio Grande do Sul', country: 'Brazil' }, addresstype: 'city' },
  { place_id: 4, display_name: 'broken row' },
];

const C = { lat: 41.1494, lng: -8.6108 };
const el = (id: number, tags: Record<string, string>, d = 0.002 * (id % 7)): OsmElement => ({ type: 'node', id, lat: C.lat + d, lon: C.lng + d, tags });
const PLACES: OsmElement[] = [
  el(1, { tourism: 'museum', name: 'Serralves Museum', museum: 'art', wikidata: 'Q1', opening_hours: 'Tu-Su 10:00-19:00' }),
  el(2, { historic: 'castle', name: 'Castle of the Moors', wikipedia: 'en:Castle of the Moors', fee: 'yes' }),
  el(3, { tourism: 'viewpoint', name: 'Miradouro da Vitória' }),
  el(4, { amenity: 'place_of_worship', building: 'cathedral', name: 'Sé do Porto', wikidata: 'Q2' }),
  el(5, { leisure: 'park', name: 'Jardim do Morro' }),
  el(6, { amenity: 'marketplace', name: 'Mercado do Bolhão', opening_hours: 'Mo-Fr 08:00-20:00; Sa 08:00-18:00' }),
  el(7, { amenity: 'restaurant', name: 'Tasca Velha', cuisine: 'portuguese;seafood' }),
  el(8, { amenity: 'cafe', name: 'Majestic Café', opening_hours: 'by appointment' }),
  el(9, { amenity: 'bar', name: 'Bar Ribeira' }),
  el(10, { tourism: 'museum', name: 'Serralves Museum', museum: 'art' }, 0.0025), // duplicate of 1 nearby
  { type: 'way', id: 11, center: { lat: C.lat + 0.01, lon: C.lng }, tags: { natural: 'beach', name: 'Praia do Molhe' } },
  el(12, { shop: 'supermarket', name: 'Not a sight' }),
  el(13, { tourism: 'museum' }), // no name
  el(20, { aeroway: 'aerodrome', iata: 'OPO', name: 'Francisco Sá Carneiro Airport' }, 0.12),
  el(21, { railway: 'station', name: 'São Bento', wikidata: 'Q3' }),
  el(22, { railway: 'station', name: 'Campanhã' }),
  el(23, { amenity: 'ferry_terminal', name: 'Leixões Cruise Terminal' }, 0.05),
];

const sq = (x: number, y: number, s: number) => [
  [{ lat: y, lon: x }, { lat: y, lon: x + s }, { lat: y + s, lon: x + s }],
  [{ lat: y + s, lon: x + s }, { lat: y + s, lon: x }, { lat: y, lon: x }], // second way closes the ring
];
const rel = (id: number, name: string, x: number, y: number, s: number, tags: Record<string, string> = {}): OsmElement => ({
  type: 'relation', id, tags: { name, boundary: 'administrative', admin_level: '10', ...tags },
  members: sq(x, y, s).map((g, i) => ({ type: 'way', ref: id * 10 + i, role: 'outer', geometry: g })),
});
const AREAS = [
  rel(101, 'Ribeira', C.lng - 0.01, C.lat - 0.01, 0.02, { wikipedia: 'en:Ribeira (Porto)' }),
  rel(102, 'Cedofeita', C.lng + 0.011, C.lat - 0.01, 0.02),
  rel(103, 'Bonfim', C.lng - 0.03, C.lat - 0.01, 0.019),
];

describe('Nominatim city search', () => {
  it('asks for settlements only, in English, without a key', () => {
    const u = new URL(searchUrl('Porto'));
    expect(u.host).toBe('nominatim.openstreetmap.org');
    expect(u.searchParams.get('featureType')).toBe('settlement');
    expect(u.searchParams.get('format')).toBe('jsonv2');
  });
  it('parses results into cities, skipping duplicates and broken rows', () => {
    const r = parseSearch(NOMINATIM);
    expect(r.map((c) => c.id)).toEqual(['osm-r1407', 'osm-n77']);
    expect(r[0]).toMatchObject({ name: 'Porto', label: 'Porto, Portugal', osmRef: 'relation/1407', wikipedia: 'pt:Porto', placeType: 'city' });
    expect(r[0].bbox).toEqual([-8.6913, 41.1383, -8.5526, 41.1859]);
    expect(r[1].label).toBe('Porto Alegre, Rio Grande do Sul, Brazil');
    expect(parseSearch({ error: 'x' })).toEqual([]);
  });
});

describe('Overpass places', () => {
  it('splits the work into sights, start points and food queries, using fast bbox filters', () => {
    expect(boxAround(C, 3000)).toBe('41.12245,-8.64659,41.17635,-8.57501');
    const sights = sightsQuery(C, 3000);
    expect(sights).toContain('[bbox:41.12245,-8.64659,41.17635,-8.57501]');
    expect(sights).not.toContain('around');
    expect(sights).not.toMatch(/restaurant/);
    expect(foodQuery(C, 3000)).toMatch(/restaurant\|cafe/);
    expect(foodQuery(C, 3000)).not.toContain('aerodrome');
    const presets = presetsQuery(C, 3000);
    expect(presets).toContain('"aeroway"="aerodrome"');
    expect(presets).not.toMatch(/restaurant/);
  });

  it('has more than one server to fall back on', () => {
    expect(overpassServers().length).toBeGreaterThanOrEqual(3);
    expect(overpassServers()[0]).toContain('private.coffee');
  });

  it('asks the fast regional server first only when the place is clearly on one continent', () => {
    expect(overpassServers({ lat: 51.5, lng: -0.12 })[0]).toBe('https://ovp.dresel.systems/api/interpreter');
    const cases: [string, number, number, string | undefined][] = [
      ['London', 51.5, -0.12, 'eu'],
      ['Lisbon', 38.71, -9.14, 'eu'],
      ['Istanbul', 41.01, 28.97, 'eu'],
      ['New York', 40.71, -74.0, 'na'],
      ['Key West', 24.55, -81.78, 'na'],
      ['Mexico City', 19.43, -99.13, 'na'],
      ['Cancún', 21.16, -86.85, 'na'],
      ['Guatemala City', 14.63, -90.51, 'ca'],
      ['Havana', 23.11, -82.37, 'ca'],
      ['San Juan', 18.47, -66.11, 'ca'],
      ['Bogotá', 4.71, -74.07, 'sa'],
      ['Buenos Aires', -34.6, -58.38, 'sa'],
      ['Marrakesh', 31.63, -8.0, 'af'],
      ['Cape Town', -33.92, 18.42, 'af'],
      ['Nairobi', -1.29, 36.82, 'af'],
      ['Kyoto', 35.01, 135.77, 'as'],
      ['Bangkok', 13.76, 100.5, 'as'],
      ['Sydney', -33.87, 151.21, 'oc'],
      ['Cairo, near Asia', 30.04, 31.24, undefined],
      ['Dubai', 25.2, 55.27, undefined],
      ['Honolulu', 21.31, -157.86, undefined],
    ];
    for (const [name, lat, lng, region] of cases) expect([name, overpassRegion({ lat, lng })]).toEqual([name, region]);
    expect(overpassServers({ lat: 25.2, lng: 55.27 }).some((u) => u.includes('dresel'))).toBe(false);
  });

  it('maps OSM tags to categories, visit times and costs', () => {
    expect(classify({ tourism: 'museum', museum: 'art' })!.categories).toEqual(['museums', 'art']);
    expect(classify({ natural: 'beach' })!.categories[0]).toBe('beaches');
    expect(classify({ amenity: 'marketplace' })!.mealStop).toBe(true);
    expect(classify({ amenity: 'nightclub' })!.categories).toEqual(['nightlife']);
    expect(classify({ shop: 'supermarket' })).toBeUndefined();
    // Historic buildings still used as offices aren't sights.
    expect(classify({ historic: 'building', office: 'government', name: 'Junta de Freguesia do Bonfim', wikidata: 'Q5' })).toBeUndefined();
    expect(classify({ historic: 'yes', amenity: 'townhall' })).toBeUndefined();
    expect(classify({ historic: 'yes', amenity: 'townhall', tourism: 'attraction' })).toBeDefined();
  });

  it('turns elements into attractions: deduped, hours parsed or marked unknown', () => {
    const { items, wiki } = parseAttractions(PLACES, 'osm-r1407', 'Porto');
    const names = items.map((a) => a.name);
    expect(names.filter((n) => n === 'Serralves Museum')).toHaveLength(1);
    expect(names).not.toContain('Not a sight');
    expect(names[0]).toBe('Serralves Museum'); // most notable first
    const by = (n: string) => items.find((a) => a.name === n)!;
    expect(by('Serralves Museum').hours.weekly?.mon).toBeUndefined();
    expect(by('Serralves Museum').hours.weekly?.tue).toEqual([{ open: '10:00', close: '19:00' }]);
    expect(by('Miradouro da Vitória').hours.alwaysOpen).toBe(true);
    expect(by('Majestic Café').hours.unknown).toBe(true); // unreadable hours are not guessed
    expect(by('Castle of the Moors').cost).toBe(2);
    expect(by('Tasca Velha').description).toBe('Portuguese and seafood restaurant in Porto.');
    expect(by('Tasca Velha').descriptionSource).toEqual({ kind: 'osm-facts', url: expect.stringContaining('openstreetmap.org/') });
    expect(by('Praia do Molhe').location).toEqual({ lat: C.lat + 0.01, lng: C.lng });
    expect(by('Praia do Molhe').source).toEqual({ kind: 'osm-overpass', ref: 'way/11', verified: false });
    expect(wiki.get(by('Castle of the Moors').id)).toEqual({ wikipedia: 'en:Castle of the Moors', wikidata: undefined });
    expect(items.every((a) => a.id.startsWith('osm-r1407:'))).toBe(true);
  });

  it('caps each category so one kind cannot fill the deck', () => {
    const parks = Array.from({ length: 30 }, (_, i) => el(200 + i, { leisure: 'park', name: `Park ${i}` }, i * 0.001));
    const { items } = parseAttractions(parks, 'x', 'X', { max: 70, perCategory: 10 });
    expect(items).toHaveLength(10);
  });

  it('finds start and return points: center, airport, stations, cruise terminal', () => {
    const p = parsePresetPoints(PLACES, 'osm-r1407', C, 'Porto');
    expect(p[0]).toMatchObject({ kind: 'city-center', name: 'Porto City Center' });
    expect(p.find((x) => x.kind === 'airport')!.name).toBe('Francisco Sá Carneiro Airport (OPO)');
    expect(p.find((x) => x.kind === 'cruise-terminal')!.name).toBe('Leixões Cruise Terminal');
    expect(p.filter((x) => x.kind === 'train-station').map((x) => x.name)).toEqual(['São Bento', 'Campanhã']);
  });
});

describe('Overpass neighborhoods', () => {
  it('prefers explicit neighborhoods, else the finest admin level with 3-40 areas', () => {
    const a = (id: number, t: Record<string, string>): OsmElement => ({ type: 'relation', id, tags: t });
    expect(pickAreaIds([a(1, { admin_level: '8' }), a(2, { admin_level: '9' }), a(3, { admin_level: '9' }), a(4, { admin_level: '9' })])).toEqual([2, 3, 4]);
    expect(pickAreaIds([a(1, { place: 'suburb' }), a(2, { place: 'quarter' }), a(3, { place: 'neighbourhood' }), a(4, { admin_level: '10' })])).toEqual([1, 2, 3]);
    expect(pickAreaIds([a(1, { admin_level: '8' })])).toEqual([]);
    // Electoral wards (central Bristol) are used when nothing else is mapped near the center.
    const ward = (id: number) => ({ ...a(id, { boundary: 'political', political_division: 'ward' }), center: { lat: 0.01, lon: 0 } });
    expect(pickAreaIds([ward(1), ward(2), ward(3), ward(4)], { center: { lat: 0, lng: 0 }, radiusMeters: 3500 })).toEqual([1, 2, 3, 4]);
    expect(areasListQuery({ lat: 0, lng: 0 }, 3500)).toContain('"political_division"="ward"');
    // A big city's 50 wards: the 40 nearest the center are kept.
    const many = Array.from({ length: 50 }, (_, i) => ({ ...a(i + 1, { boundary: 'political', political_division: 'ward' }), center: { lat: 0.0005 * (i + 1), lon: 0 } }));
    const picked = pickAreaIds(many, { center: { lat: 0, lng: 0 }, radiusMeters: 3500 });
    expect(picked).toHaveLength(40);
    expect(picked).toContain(1);
    expect(picked).not.toContain(50);
    // Outlying villages (middle far from the city center) don't count as the city's neighborhoods.
    const at = (id: number, lat: number, tags: Record<string, string>) => ({ ...a(id, tags), center: { lat, lon: 0 } });
    const near = { center: { lat: 0, lng: 0 }, radiusMeters: 3500 };
    expect(pickAreaIds([at(1, 0.01, { admin_level: '10' }), at(2, 0.012, { admin_level: '10' }), at(3, 0.015, { admin_level: '10' }), at(4, 0.2, { admin_level: '8' }), at(5, 0.25, { admin_level: '8' }), at(6, 0.3, { admin_level: '8' }), at(7, 0.35, { admin_level: '8' })], near)).toEqual([1, 2, 3]);
    // Portugal: 5 housing estates tagged place=neighbourhood vs 19 parishes: the parishes win.
    const parishes = Array.from({ length: 19 }, (_, i) => a(100 + i, { admin_level: '8' }));
    const estates = Array.from({ length: 5 }, (_, i) => a(200 + i, { place: 'neighbourhood' }));
    expect(pickAreaIds([...estates, ...parishes, a(300, { admin_level: '7' })])).toHaveLength(19);
  });

  it('asks for member geometry (body verbosity), or no outlines come back', () => {
    const q = areasGeometryQuery([3372413, 5]);
    expect(q).toContain('rel(id:3372413,5);');
    expect(q).toMatch(/out geom;/);
    expect(q).not.toMatch(/out tags/);
  });

  it('joins ways into closed rings, reversing where needed', () => {
    const rings = assembleRings([[[0, 0], [1, 0]], [[1, 1], [1, 0]], [[1, 1], [0, 1], [0, 0]]]);
    expect(rings).toEqual([[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]]);
    expect(assembleRings([[[0, 0], [1, 0], [1, 1]]])).toEqual([]); // open rings are dropped
    // Ways that join at the start of the ring, in any order or direction.
    const shuffled = assembleRings([[[1, 1], [0, 1]], [[0, 1], [0, 0]], [[1, 0], [1, 1]], [[0, 0], [1, 0]]]);
    expect(shuffled).toHaveLength(1);
    expect(shuffled[0][0]).toEqual(shuffled[0][shuffled[0].length - 1]);
    expect(new Set(shuffled[0].map((p) => p.join(','))).size).toBe(4);
  });

  it('simplifies outlines but keeps them closed', () => {
    const ring: [number, number][] = [[0, 0], [0.5, 0.00001], [1, 0], [1, 1], [0, 1], [0, 0]];
    const s = simplify(ring, 0.0001);
    expect(s).not.toContainEqual([0.5, 0.00001]);
    expect(s[0]).toEqual(s[s.length - 1]);
  });

  it('marks every live area "unknown" with no invented sources', () => {
    const { items, wiki } = parseAreas(AREAS, 'osm-r1407', 'Porto');
    expect(items).toHaveLength(3);
    for (const f of items) {
      expect(f.properties.cautionLevel).toBe('unknown');
      expect(f.properties.visitorStatus).toBe('unknown');
      expect(f.properties.statusSources).toEqual([]);
    }
    expect(pointInArea(C, items[0].geometry)).toBe(true);
    expect(wiki.get('osm-r1407:a101')).toEqual({ wikipedia: 'en:Ribeira (Porto)', wikidata: undefined });
  });
});

describe('Wikipedia summaries', () => {
  it('splits tags and cleans extracts', () => {
    expect(splitWikipediaTag('pt:Torre de Belém')).toEqual({ lang: 'pt', title: 'Torre de Belém' });
    expect(cleanExtract('Ribeira (Porto) is a district.')).toBe('Ribeira (Porto) is a district.');
    expect(cleanExtract('Belém Tower (Portuguese: Torre de Belém, pronounced [ˈtoʁɨ]) is a fortification. It was built in 1519.')).toBe(
      'Belém Tower is a fortification. It was built in 1519.',
    );
    expect(cleanExtract('A. '.repeat(200), 280).length).toBeLessThanOrEqual(281);
  });
  it('follows normalized titles and redirects back to what was asked', () => {
    const json = {
      query: {
        normalized: [{ from: 'castle_of_the_Moors', to: 'Castle of the Moors' }],
        redirects: [{ from: 'Castle of the Moors', to: 'Moorish Castle' }],
        pages: [
          { title: 'Moorish Castle', extract: 'A hilltop castle.', thumbnail: { source: 'https://upload.wikimedia.org/x.jpg' } },
          { title: 'Nope', missing: true },
        ],
      },
    };
    const m = parseExtracts(json, 'en', ['castle_of_the_Moors', 'Nope']);
    expect(m.get('castle_of_the_Moors')).toMatchObject({ extract: 'A hilltop castle.', thumbnail: 'https://upload.wikimedia.org/x.jpg' });
    expect(m.has('Nope')).toBe(false);
  });
});

// ---------- end to end with a fake network ----------
const isFood = (e: OsmElement) => !!e.tags?.amenity?.match(/restaurant|cafe|bar/);
const isPreset = (e: OsmElement) => !!(e.tags?.aeroway || e.tags?.railway || e.tags?.amenity === 'ferry_terminal');
function fakeNetwork(opts: { overpassDown?: boolean; firstServer?: 'down' | 'html' | 'remark'; failFood?: boolean } = {}) {
  const calls: string[] = [];
  global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = typeof init?.body === 'string' ? decodeURIComponent(init.body) : '';
    const isOverpass = /overpass|interpreter/.test(url);
    calls.push(isOverpass ? `${new URL(url).host}:${body.includes('rel(id:') ? 'geom' : body.includes('boundary') ? 'areas' : body.includes('restaurant') ? 'food' : body.includes('aerodrome') ? 'presets' : 'sights'}` : new URL(url).host);
    const ok = (j: unknown) => ({ ok: true, status: 200, text: async () => JSON.stringify(j) }) as Response;
    if (isOverpass && url.includes('ovp.dresel.systems') && opts.firstServer) {
      if (opts.firstServer === 'down') return { ok: false, status: 504, text: async () => 'Gateway Timeout' } as Response;
      if (opts.firstServer === 'html') return { ok: true, status: 200, text: async () => '<?xml version="1.0"?><html>error</html>' } as Response;
      return ok({ elements: [], remark: 'runtime error: Query timed out in "query" at line 3 after 31 seconds.' });
    }
    if (url.includes('open-meteo')) return ok({ timezone: 'Europe/Lisbon' });
    if (isOverpass) {
      if (opts.failFood && body.includes('restaurant')) return { ok: false, status: 504, text: async () => '' } as Response;
      if (opts.overpassDown) return { ok: false, status: 504, text: async () => '' } as Response;
      if (body.includes('rel(id:')) return ok({ elements: AREAS });
      if (body.includes('boundary')) return ok({ elements: AREAS.map((a) => ({ type: 'relation', id: a.id, tags: a.tags })) });
      const wantFood = body.includes('restaurant');
      const wantPresets = body.includes('aerodrome');
      return ok({ elements: PLACES.filter((e) => (wantFood ? isFood(e) : wantPresets ? isPreset(e) : !isFood(e) && !isPreset(e))) });
    }
    if (url.includes('wikivoyage')) {
      const q = new URL(url).searchParams;
      if (q.get('list') === 'geosearch') return ok({ query: { geosearch: [{ title: 'Porto' }, { title: 'Vila Nova de Gaia' }] } });
      return ok({ query: { pages: [{ title: 'Porto', revisions: [{ slots: { main: { content: PORTO_GUIDE } } }] }] } });
    }
    if (url.includes('wikidata')) return ok({ entities: { Q1: { sitelinks: { enwiki: { title: 'Serralves' } } } } });
    if (url.includes('wikipedia')) {
      const titles = new URL(url).searchParams.get('titles')!.split('|');
      return ok({ query: { pages: titles.map((t) => ({ title: t, extract: `${t} is a notable place in Porto.`, thumbnail: { source: `https://img/${encodeURIComponent(t)}.jpg` } })) } });
    }
    throw new Error(`unexpected ${url}`);
  }) as jest.Mock;
  return calls;
}

const PORTO: CityResult = parseSearch(NOMINATIM)[0];
const PORTO_GUIDE = `==Stay safe==
Porto is generally a safe city.

Take care in the alleys of Ribeira late at night, where pickpockets work the crowds.

==Connect==
Wi-fi.`;

describe('loading a live city', () => {
  beforeEach(() => {
    OVERPASS_RETRY.waitsMs = [1, 1];
    resetOverpassPreference();
    resetLiveSession();
    return require('@react-native-async-storage/async-storage').clear();
  });

  it('is usable after the quick part, then fills in restaurants and neighborhoods in the background', async () => {
    const calls = fakeNetwork();
    const steps: string[] = [];
    const events: string[] = [];
    const unsub = subscribeLiveUpdates((id) => events.push(id));
    const b = await prepareLiveCity(PORTO, (s) => steps.push(s));

    // Quick part: sights, start points, time zone, Wikipedia text and photos. Nothing waits for food or areas.
    expect(b.destination).toMatchObject({ id: 'osm-r1407', timeZone: 'Europe/Lisbon', origin: 'osm', sampleData: false });
    expect(b.destination.summary).toBe('Porto, Portugal. Places from OpenStreetMap.'); // only a Portuguese article: never mix languages
    expect(b.destination.presetPoints.some((p) => p.kind === 'airport')).toBe(true);
    expect(b.attractions.find((a) => a.name === 'Serralves Museum')).toMatchObject({
      description: 'Serralves is a notable place in Porto.', photoUrl: 'https://img/Serralves.jpg', photoCredit: 'Image via Wikipedia',
    });
    expect(b.attractions.some((a) => a.name === 'Tasca Velha')).toBe(false);
    expect(b.neighborhoods.features).toEqual([]);
    expect(b.pending).toEqual(['food', 'areas', 'safety']);
    expect(steps.length).toBeGreaterThanOrEqual(2);
    expect(calls.filter((c) => c.includes(':')).slice(0, 2).sort()).toEqual(['ovp.dresel.systems:presets', 'ovp.dresel.systems:sights']);

    // Background part.
    await waitForEnrichment('osm-r1407');
    unsub();
    expect(events.length).toBeGreaterThanOrEqual(2); // started, finished
    const data = await loadDestinationData('osm-r1407');
    expect(data.attractions.map((a) => a.name)).toEqual(expect.arrayContaining(['Tasca Velha', 'Bar Ribeira', 'Serralves Museum']));
    // Nothing the user could already have swiped disappears: the quick part's places keep their ids.
    expect(b.attractions.every((a) => data.attractions.some((x) => x.id === a.id))).toBe(true);
    expect(data.neighborhoods.features.find((f) => f.properties.name === 'Ribeira')!.properties.description).toContain('Ribeira (Porto)');
    expect(data.attractions.some((a) => a.neighborhoodId === 'osm-r1407:a101')).toBe(true);
    // Caution from the travel guide: the named area is quoted and cited; the rest say what was checked.
    const ribeira = data.neighborhoods.features.find((f) => f.properties.name === 'Ribeira')!.properties;
    expect(ribeira).toMatchObject({ cautionLevel: 'elevated', visitorStatus: 'fine' });
    expect(ribeira.statusSources[0].url).toBe('https://en.wikivoyage.org/wiki/Porto#Stay_safe');
    const other = data.neighborhoods.features.find((f) => f.properties.name !== 'Ribeira')!.properties;
    expect(other.cautionLevel).toBe('unknown');
    expect(other.cautionReason).toContain('City-wide: "Porto is generally a safe city."');
    const saved = (await require('@react-native-async-storage/async-storage').getItem('travel-itinerary:v1:live:city:osm-r1407')) as string;
    expect(JSON.parse(saved).pending).toEqual([]);
    expect(calls.filter((c) => c.includes(':')).slice(2).sort()).toEqual(['ovp.dresel.systems:areas', 'ovp.dresel.systems:food', 'ovp.dresel.systems:geom']);

    // The rest of the app sees it like any other destination.
    expect((await destinationCatalog.listDestinations()).map((d) => d.id)).toEqual(['lisbon', 'key-west', 'osm-r1407']);
    // Live data passes the same validator as seed data (the airport sits outside the city's bbox, which is fine).
    expect(validateDestination(data.destination).filter((e) => !/outside bbox/.test(e))).toEqual([]);
    expect(validateNeighborhoods(data.destination, data.neighborhoods)).toEqual([]);
    expect(validateAttractions(data.destination, data.attractions, data.neighborhoods)).toEqual([]);

    // And the planner can build a day from it: every like is in the plan or on Didn't fit.
    let profile = createProfile([]);
    for (const a of data.attractions.slice(0, 6)) profile = applySwipe(profile, a, 'like');
    const plan = buildItinerary({
      settings: {
        destinationId: 'osm-r1407', startPoint: C, startPointName: 'Porto city center', date: '2026-12-15', startTime: '10:00',
        endTime: '16:00', groupSize: 1, walking: 'moderate', budget: 'medium', transport: 'walk', interests: [], avoidFlaggedAreas: true,
      },
      attractions: data.attractions,
      neighborhoods: data.neighborhoods.features,
      profile,
    });
    expect(plan.stops.length).toBeGreaterThan(2);
    const liked = data.attractions.slice(0, 6).map((a) => a.id);
    const accounted = new Set([...plan.stops.map((st) => st.attractionId), ...plan.didNotFit.map((d) => d.attractionId)]);
    expect(liked.every((id) => accounted.has(id))).toBe(true);
    // The guide's warning about Ribeira now shows up when the day walks through it (routing itself is unchanged).
    const touched = plan.stops.some((st) => st.legIn.viaNeighborhoodIds?.includes('osm-r1407:a101') || data.attractions.find((a) => a.id === st.attractionId)?.neighborhoodId === 'osm-r1407:a101');
    expect(plan.warnings.some((w) => w.code === 'elevated-caution-on-route')).toBe(touched || !!plan.returnLeg?.viaNeighborhoodIds?.includes('osm-r1407:a101'));

    // Second time: no network at all (once the background photo lookups are done).
    await waitForPhotos('osm-r1407');
    const again = fakeNetwork({ overpassDown: true });
    await prepareLiveCity(PORTO);
    expect(again).toEqual([]);
    expect((await savedLiveCities())[0].id).toBe('osm-r1407');
  });

  it('keeps a city usable when restaurants fail to load, and picks them up on the next try', async () => {
    fakeNetwork({ failFood: true });
    await prepareLiveCity(PORTO);
    await waitForEnrichment('osm-r1407');
    let data = await loadDestinationData('osm-r1407');
    expect(data.attractions.some((a) => a.name === 'Tasca Velha')).toBe(false);
    expect(data.neighborhoods.features).toHaveLength(3); // the parts that worked are kept
    const saved = JSON.parse((await require('@react-native-async-storage/async-storage').getItem('travel-itinerary:v1:live:city:osm-r1407')) as string);
    expect(saved.pending).toEqual(['food']);
    expect(saved.notes[0]).toMatch(/Restaurants and bars couldn't load/);

    const calls = fakeNetwork();
    startEnrichment(PORTO, true);
    await waitForEnrichment('osm-r1407');
    data = await loadDestinationData('osm-r1407');
    expect(data.attractions.some((a) => a.name === 'Tasca Velha')).toBe(true);
    expect(calls.filter((c) => c.includes(':'))).toEqual(['overpass.private.coffee:food']); // only the missing part is fetched (the regional server failed it, so it rests)
    const after = JSON.parse((await require('@react-native-async-storage/async-storage').getItem('travel-itinerary:v1:live:city:osm-r1407')) as string);
    expect(after).toMatchObject({ pending: [], notes: [] });
  });

  it('gives a readable error when every OpenStreetMap server is down and nothing is saved', async () => {
    fakeNetwork({ overpassDown: true });
    await expect(prepareLiveCity(PORTO)).rejects.toThrow(/servers are busy right now, so Porto couldn't load.*HTTP 504/);
  });

  it.each(['down', 'html', 'remark'] as const)('moves on to the next server when the first is %s', async (firstServer) => {
    const calls = fakeNetwork({ firstServer });
    const b = await prepareLiveCity(PORTO, undefined, true);
    expect(b.attractions.length).toBeGreaterThan(5);
    expect(calls.filter((c) => c.endsWith(':sights'))).toEqual(['ovp.dresel.systems:sights', 'overpass.private.coffee:sights']);
    // The regional server is skipped for a while, and the server that worked is tried first for the rest of the load.
    await waitForEnrichment('osm-r1407');
    expect(calls.filter((c) => c.endsWith(':food'))).toEqual(['overpass.private.coffee:food']);
  });

  it('falls back to the saved copy if a refresh fails', async () => {
    fakeNetwork();
    await prepareLiveCity(PORTO);
    fakeNetwork({ overpassDown: true });
    const b = await prepareLiveCity(PORTO, undefined, true);
    expect(b.attractions.length).toBeGreaterThan(5);
  });
});

describe('pickAreaIds sensible sets', () => {
  const at = (id: number, dLat: number, t: Record<string, string>): OsmElement => ({ type: 'relation', id, tags: t, center: { lat: 45 + dLat, lon: 5 } });
  const near = { center: { lat: 45, lng: 5 }, radiusMeters: 4000 };
  it('skips tiny city blocks and outlying districts when a better set exists', () => {
    const blocks = [1, 2, 3, 4, 5].map((i) => at(i, i * 0.0001, { admin_level: '10' })); // within ~50 m
    const wards = [10, 11, 12].map((i, k) => at(i, 0.01 * (k + 1), { admin_level: '8' })); // 1-3 km
    expect(pickAreaIds([...blocks, ...wards], near)).toEqual([10, 11, 12]);
    const outlying = [20, 21, 22, 23].map((i, k) => at(i, 0.04 + k * 0.001, { admin_level: '9' })); // ~4.4 km
    expect(pickAreaIds([...outlying, ...wards], near)).toEqual([10, 11, 12]);
  });
  it('falls back to the biggest set when none is sensible', () => {
    const blocks = [1, 2, 3, 4].map((i) => at(i, i * 0.0001, { admin_level: '10' }));
    expect(pickAreaIds(blocks, near)).toEqual([1, 2, 3, 4]);
  });
});
