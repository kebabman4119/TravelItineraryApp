import { buildMapHtml, CAUTION_COLORS, RIDE_COLOR, TAXI_COLOR, WALK_COLOR, itineraryMapData, MAPLIBRE_JS, MAP_MESSAGE_TYPE, MAP_READY_TYPE } from '../src/core/mapHtml';
import { buildItinerary } from '../src/core/scheduler';
import { applySwipe, createProfile } from '../src/core/scoring';
import type { TripSettings } from '../src/core/types';
import { SEED_DESTINATIONS, SEED_FILES } from '../src/data/seed';

const { attractions, neighborhoods } = SEED_FILES.lisbon;
const byId = new Map(attractions.attractions.map((a) => [a.id, a]));
const center = SEED_DESTINATIONS.destinations.find((d) => d.id === 'lisbon')!.presetPoints.find((p) => p.kind === 'city-center')!;
const picks = ['miradouro-sao-pedro-alcantara', 'time-out-market', 'praca-do-comercio', 'castelo-sao-jorge'].map((id) => byId.get(`lisbon:${id}`)!);

function makePlan(over: Partial<TripSettings> = {}) {
  const profile = picks.reduce((p, a, i) => applySwipe(p, a, 'like', `t${i}`), createProfile());
  return buildItinerary({
    settings: {
      destinationId: 'lisbon',
      startPoint: center.location,
      startPointName: center.name,
      date: '2026-12-08',
      startTime: '10:00',
      endTime: '14:00',
      groupSize: 1,
      walking: 'moderate',
      budget: 'medium',
      transport: 'walk',
      interests: [],
      avoidFlaggedAreas: true,
      ...over,
    },
    attractions: attractions.attractions,
    neighborhoods: neighborhoods.features,
    profile,
  });
}

describe('itineraryMapData', () => {
  it('has a start marker, one numbered marker per stop and one leg per stop', () => {
    const plan = makePlan();
    const d = itineraryMapData(plan, byId, neighborhoods.features);
    expect(d.points[0]).toMatchObject({ kind: 'start', label: 'S' });
    expect(d.points.filter((p) => p.kind === 'stop').map((p) => p.label)).toEqual(plan.stops.map((_, i) => String(i + 1)));
    // One leg per stop plus the walk back to the start (no extra marker: S is already there).
    expect(d.legs).toHaveLength(plan.stops.length + 1);
    expect(d.legs[0].path[0]).toEqual(center.location);
    expect(d.legs[d.legs.length - 1].path.at(-1)).toEqual(center.location);
    expect(d.points.some((p) => p.kind === 'return')).toBe(false);
  });

  it('has no walk back when the round trip is off', () => {
    const plan = makePlan({ roundTrip: false });
    expect(itineraryMapData(plan, byId, neighborhoods.features).legs).toHaveLength(plan.stops.length);
  });

  it('marks the neighborhoods the route passes through and colors them by caution', () => {
    const d = itineraryMapData(makePlan(), byId, neighborhoods.features);
    const bairro = d.neighborhoods.features.find((f) => f.properties.name.startsWith('Bairro Alto'))!;
    expect(bairro.properties.onRoute).toBe(true);
    expect(bairro.properties.color).toBe(CAUTION_COLORS.elevated);
    const belem = d.neighborhoods.features.find((f) => f.properties.name === 'Belém')!;
    expect(belem.properties.onRoute).toBe(false);
  });

  it('describes each neighborhood and lists things to see there', () => {
    const d = itineraryMapData(makePlan(), byId, neighborhoods.features);
    const belem = d.neighborhoods.features.find((f) => f.properties.name === 'Belém')!;
    expect(belem.properties.description).toMatch(/Discovery/);
    expect(belem.properties.highlights).toContain('Jerónimos Monastery');
  });

  it('adds a return leg and marker with a deadline', () => {
    const plan = makePlan({
      endTime: '23:00',
      deadline: { kind: 'train', returnPoint: { lat: 38.714, lng: -9.1225 }, returnPointName: 'Santa Apolónia', at: '15:00', bufferMinutes: 30 },
    });
    const d = itineraryMapData(plan, byId, neighborhoods.features);
    expect(d.points[d.points.length - 1]).toMatchObject({ kind: 'return', name: 'Santa Apolónia' });
    expect(d.legs).toHaveLength(plan.stops.length + 1);
  });
});

describe('buildMapHtml', () => {
  it('lets one finger scroll the page (two fingers move the map) and tells the app when it is ready', () => {
    const html = buildMapHtml(itineraryMapData(makePlan(), byId, neighborhoods.features), { tileUrl: 'https://example.org/{z}/{x}/{y}.png' });
    expect(html).toContain('cooperativeGestures: true');
    expect(html).toContain(MAP_READY_TYPE);
    expect(html).toContain('signalReady()');
  });

  it('is a full page that loads MapLibre with a style URL basemap', () => {
    const html = buildMapHtml(itineraryMapData(makePlan(), byId, neighborhoods.features), {
      styleUrl: 'https://tiles.openfreemap.org/styles/liberty',
    });
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain(MAPLIBRE_JS);
    expect(html).toContain('tiles.openfreemap.org/styles/liberty');
  });

  it('can fall back to raster tiles with OSM attribution', () => {
    const html = buildMapHtml(itineraryMapData(makePlan(), byId, neighborhoods.features), { tileUrl: 'https://example.org/{z}/{x}/{y}.png' });
    expect(html).toContain('example.org');
    expect(html).toContain('OpenStreetMap');
  });

  it('defaults to OpenFreeMap, never the openstreetmap.org tile servers', () => {
    const { config } = require('../src/services/config');
    expect(config.mapStyleUrl).toContain('openfreemap.org');
    expect(config.mapTileUrl).not.toContain('tile.openstreetmap.org');
  });

  it('draws an offline map from saved data and accepts in-place updates', () => {
    const html = buildMapHtml(itineraryMapData(makePlan(), byId, neighborhoods.features), 'https://t/{z}/{x}/{y}.png');
    expect(html).toContain('function drawOffline');
    expect(html).toContain('Offline map');
    expect(html).toContain('window.__setData');
    expect(html).toContain(JSON.stringify(MAP_MESSAGE_TYPE));
  });

  it('has a map key that tells walk, bus/train, taxi and estimates apart, separate from area caution', () => {
    const html = buildMapHtml(itineraryMapData(makePlan(), byId, neighborhoods.features), 'https://t/{z}/{x}/{y}.png');
    for (const k of ['walk', 'transit', 'taxi', 'est']) expect(html).toContain(`data-k="${k}"`);
    for (const label of ['Walk', 'Bus / train', 'Taxi', 'Rough estimate', 'Area caution']) expect(html).toContain(label);
    expect(html).toContain(TAXI_COLOR);
    expect(html).toContain(RIDE_COLOR);
    expect(html).toContain(WALK_COLOR);
    expect(new Set([TAXI_COLOR, RIDE_COLOR, WALK_COLOR, ...Object.values(CAUTION_COLORS)]).size).toBe(7);
    expect(html).toContain('updateKey(DATA)');
  });

  it('says where each area\'s caution level comes from, and never calls unchecked areas sample data', () => {
    const unchecked = neighborhoods.features.map((f) => ({
      ...f,
      properties: { ...f.properties, cautionLevel: 'unknown' as const, visitorStatus: 'unknown' as const, statusSources: [] },
    }));
    const d = itineraryMapData(makePlan(), byId, unchecked);
    expect(d.neighborhoods.features.every((a) => /No safety source has been checked for this area/.test(a.properties.note))).toBe(true);
    expect(d.neighborhoods.features.some((a) => /Sample data/.test(a.properties.note))).toBe(false);
    const cited = itineraryMapData(makePlan(), byId, neighborhoods.features, true);
    const known = cited.neighborhoods.features.find((a) => a.properties.caution !== 'unknown')!;
    expect(known.properties.note).toMatch(/^Source: .+ Sample data to verify\./);
    const live = itineraryMapData(makePlan(), byId, neighborhoods.features, false);
    expect(live.neighborhoods.features.find((a) => a.properties.caution !== 'unknown')!.properties.note).not.toMatch(/Sample data/);
  });

  it('cannot be broken out of by names containing HTML', () => {
    const d = itineraryMapData(makePlan(), byId, neighborhoods.features);
    d.points[0].name = '</script><script>alert(1)</script>';
    const html = buildMapHtml(d, 'https://t/{z}/{x}/{y}.png');
    expect(html).not.toContain('</script><script>alert(1)');
  });
});
