import { estimateLeg } from '../src/core/routing';
import { buildItinerary } from '../src/core/scheduler';
import { applySwipe, createProfile } from '../src/core/scoring';
import { applyRoadRoute, applyStreetRoute, legsNeedingStreetRoutes, roadKey, streetKey, TAXI, type StreetLeg } from '../src/core/streetRoutes';
import { itineraryMapData } from '../src/core/mapHtml';
import type { Attraction, AreaGeometry, LatLng, NeighborhoodFeature, TripSettings } from '../src/core/types';
import { fetchStreetRoute, STREET_RETRY, parseOsrmRoute, routeUrl, thin } from '../src/services/streetRoutes';

const A: LatLng = { lat: 0, lng: 0 };
const B: LatLng = { lat: 0, lng: 0.01 }; // about 1.1 km east
const opts = { transport: 'walk' as const, walking: 'moderate' as const, avoid: [] as AreaGeometry[] };

const street = (over: Partial<StreetLeg> = {}): StreetLeg => ({
  distanceMeters: 1400,
  durationMinutes: 17.2,
  geometry: [A, { lat: 0.002, lng: 0.004 }, { lat: 0.001, lng: 0.008 }, B],
  ...over,
});

const box = (x0: number, y0: number, x1: number, y1: number): AreaGeometry => ({
  type: 'Polygon',
  coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]],
});

describe('OSRM client', () => {
  it('asks the foot server for a full GeoJSON route through all the points, in lng,lat order', () => {
    const u = routeUrl([A, { lat: 1, lng: 2 }, B], 'https://example.org/routed-foot/');
    expect(u.startsWith('https://example.org/routed-foot/route/v1/driving/0.000000,0.000000;2.000000,1.000000;0.010000,0.000000?')).toBe(true);
    expect(u).toContain('overview=full');
    expect(u).toContain('geometries=geojson');
  });

  it('parses a response and rejects empty ones', () => {
    const ok = { code: 'Ok', routes: [{ distance: 1234.5, duration: 900, geometry: { coordinates: [[0, 0], [0.01, 0.002], [0.02, 0]] } }] };
    expect(parseOsrmRoute(ok)).toEqual({ distanceMeters: 1234.5, durationMinutes: 15, geometry: [{ lat: 0, lng: 0 }, { lat: 0.002, lng: 0.01 }, { lat: 0, lng: 0.02 }] });
    expect(parseOsrmRoute({ code: 'NoRoute', routes: [] })).toBeUndefined();
    expect(parseOsrmRoute({ code: 'Ok', routes: [{ distance: 1, duration: 1, geometry: { coordinates: [[0, 0]] } }] })).toBeUndefined();
    expect(parseOsrmRoute(null)).toBeUndefined();
  });

  it('thins long paths but keeps both ends', () => {
    const path = Array.from({ length: 1000 }, (_, i) => ({ lat: i, lng: 0 }));
    const t = thin(path, 100);
    expect(t).toHaveLength(100);
    expect(t[0]).toEqual(path[0]);
    expect(t[99]).toEqual(path[999]);
    expect(thin(path.slice(0, 50), 100)).toHaveLength(50);
  });

  it('fetches through the HTTP helper and gives a readable error for NoRoute', async () => {
    const reply = (j: unknown) => ({ ok: true, status: 200, text: async () => JSON.stringify(j) }) as Response;
    global.fetch = jest.fn(async () => reply({ code: 'Ok', routes: [{ distance: 100, duration: 120, geometry: { coordinates: [[0, 0], [0, 0.001]] } }] })) as jest.Mock;
    expect((await fetchStreetRoute([A, B])).durationMinutes).toBe(2);
    global.fetch = jest.fn(async () => reply({ code: 'NoRoute' })) as jest.Mock;
    await expect(fetchStreetRoute([A, B])).rejects.toThrow(/no route found \(NoRoute\)/);
  });
});

describe('laying a street route over an estimate', () => {
  it('keys walks by their estimate path, so a detour gets its own route', () => {
    const direct = estimateLeg('a', A, 'b', B, opts);
    expect(direct.points).toEqual([A, B]);
    expect(streetKey(direct.points!)).toBe('0.00000,0.00000>0.00000,0.01000');
    const detour = estimateLeg('a', A, 'b', B, { ...opts, avoid: [box(0.004, -0.001, 0.006, 0.001)] });
    expect(detour.points!.length).toBeGreaterThan(2);
    expect(streetKey(detour.points!)).not.toBe(streetKey(direct.points!));
  });

  it('swaps in real distance, time and geometry, and recomputes the neighborhoods passed', () => {
    const est = estimateLeg('a', A, 'b', B, opts);
    const n: NeighborhoodFeature = {
      type: 'Feature', geometry: box(0.003, 0.0015, 0.005, 0.0025),
      properties: { id: 't:n', destinationId: 't', name: 'N', character: '', description: '', tags: [], visitorStatus: 'unknown', cautionLevel: 'unknown', cautionReason: '', statusNote: '', statusSources: [], interesting: false, verified: false },
    };
    expect(est.viaNeighborhoodIds).toEqual([]); // the straight line misses it
    const real = applyStreetRoute(est, street(), [], [n]);
    expect(real).toMatchObject({ provider: 'osrm', distanceMeters: 1400, durationMinutes: 18, mode: 'walk' });
    expect(real.geometry).toHaveLength(4);
    expect(real.viaNeighborhoodIds).toEqual(['t:n']); // the street bends through it
  });

  it('keeps the detour estimate if the street route crosses a flagged area', () => {
    const flagged = box(0.003, 0.0015, 0.005, 0.0025);
    const est = estimateLeg('a', A, 'b', B, { ...opts, avoid: [flagged] });
    const result = applyStreetRoute(est, street(), [flagged], []);
    expect(result.provider).toBe('estimate');
    expect(result.note).toMatch(/crosses a flagged area/);
  });

  it('leaves transit, blocked and unrouted legs alone', () => {
    const est = estimateLeg('a', A, 'b', B, opts);
    expect(applyStreetRoute({ ...est, mode: 'transit' }, street(), [], [])).toMatchObject({ provider: 'estimate' });
    expect(applyStreetRoute({ ...est, blocked: true }, street(), [], [])).toMatchObject({ provider: 'estimate' });
    expect(applyStreetRoute(est, undefined, [], [])).toBe(est);
  });

  it('lists only the walks that still need a route, once each', () => {
    const e1 = estimateLeg('a', A, 'b', B, opts);
    const e2 = estimateLeg('b', B, 'c', { lat: 0, lng: 0.02 }, opts);
    const have = new Map([[streetKey(e2.points!), street()]]);
    const need = legsNeedingStreetRoutes([e1, e1, e2], have);
    expect(need.map((n) => n.key)).toEqual([streetKey(e1.points!)]);
    expect(need[0].profile).toBe('foot');
    expect(legsNeedingStreetRoutes([applyStreetRoute(e1, street(), [], [])], new Map())).toEqual([]);
  });
});

describe('taxi legs on real roads', () => {
  const ride = { ...estimateLeg('a', A, 'b', B, opts), mode: 'transit' as const };

  it('asks for a car route between the two ends of rides with no real line', () => {
    const need = legsNeedingStreetRoutes([ride, ride], new Map());
    expect(need).toEqual([{ key: roadKey(ride.points!), points: [A, B], profile: 'car' }]);
    expect(roadKey(ride.points!)).not.toBe(streetKey(ride.points!));
    // A ride on a real line, or one already on the road, needs nothing.
    const real = { ...ride, ride: {} as never };
    expect(legsNeedingStreetRoutes([real, applyRoadRoute(ride, street(), [], [])], new Map())).toEqual([]);
  });

  it('follows the road, with traffic and a few minutes to get a taxi', () => {
    const out = applyRoadRoute(ride, street({ durationMinutes: 10, distanceMeters: 2500 }), [], []);
    expect(out).toMatchObject({ provider: 'osrm', mode: 'transit', distanceMeters: 2500 });
    expect(out.durationMinutes).toBe(Math.ceil(10 * TAXI.trafficFactor + TAXI.pickupMinutes));
    expect(out.geometry).toHaveLength(4);
    const map = itineraryMapData(
      { settings: {} as TripSettings, stops: [{ attractionId: 'b', legIn: { ...out, toId: 'b' } }] } as never,
      new Map([['b', { id: 'b', name: 'B', location: B } as Attraction]]),
      [],
    );
    expect(map.legs[0]).toMatchObject({ mode: 'taxi', road: true });
    expect(map.legs[0].path).toHaveLength(4);
  });

  it('does not drive through a flagged area, and leaves walks and real rides alone', () => {
    const crossed = applyRoadRoute(ride, street(), [box(0.003, 0.001, 0.005, 0.003)], []);
    expect(crossed.provider).toBe('estimate');
    expect(crossed.note).toMatch(/flagged area/);
    const walk = estimateLeg('a', A, 'b', B, opts);
    expect(applyRoadRoute(walk, street(), [], [])).toBe(walk);
  });
});

describe('planning with street routes', () => {
  const place = (id: string, lng: number): Attraction => ({
    id: `t:${id}`, destinationId: 't', name: id, categories: ['history'], tags: [], description: 'x',
    location: { lat: 0, lng }, visitMinutes: { typical: 45, min: 20, max: 60 }, cost: 0, indoor: false,
    hours: { alwaysOpen: true }, source: { kind: 'seed', verified: false },
  });
  const attractions = [place('a', 0.006), place('b', 0.012), place('c', 0.018), place('d', 0.024)];
  const settings: TripSettings = {
    destinationId: 't', startPoint: A, startPointName: 'S', date: '2026-12-08', startTime: '10:00', endTime: '14:00',
    groupSize: 1, walking: 'moderate', budget: 'medium', transport: 'walk', interests: [], avoidFlaggedAreas: true,
  };
  const profile = attractions.reduce((p, a, i) => applySwipe(p, a, 'like', `s${i}`), createProfile());
  const input = { settings, attractions, neighborhoods: [], profile };

  it('re-times the same day with real distances, keeping the order', () => {
    const base = buildItinerary(input);
    const order = base.stops.map((s) => s.attractionId);
    const legs = new Map<string, StreetLeg>();
    base.stops.forEach((s) => {
      // Real walks are 15% longer than the estimate.
      legs.set(streetKey(s.legIn.points!), { distanceMeters: s.legIn.distanceMeters * 1.15, durationMinutes: s.legIn.durationMinutes * 1.15, geometry: s.legIn.points! });
    });
    const real = buildItinerary({ ...input, manualOrder: order, streetLegs: legs });
    expect(real.stops.map((s) => s.attractionId)).toEqual(order);
    expect(real.stops.every((s) => s.legIn.provider === 'osrm')).toBe(true);
    expect(toMin(real.endsAt)).toBeGreaterThan(toMin(base.endsAt));
    const map = itineraryMapData(real, new Map(attractions.map((a) => [a.id, a])), []);
    expect(map.legs[0].path).toEqual(real.stops[0].legIn.geometry);
  });

  it('accounts for every like even when real walks no longer fit', () => {
    const base = buildItinerary(input);
    const legs = new Map<string, StreetLeg>();
    base.stops.forEach((s) => legs.set(streetKey(s.legIn.points!), { distanceMeters: 9000, durationMinutes: 110, geometry: s.legIn.points! }));
    const real = buildItinerary({ ...input, manualOrder: base.stops.map((s) => s.attractionId), streetLegs: legs });
    expect(real.stops.length).toBeLessThan(base.stops.length);
    const accounted = new Set([...real.stops.map((s) => s.attractionId), ...real.didNotFit.map((d) => d.attractionId)]);
    expect(attractions.every((a) => accounted.has(a.id))).toBe(true);
    expect(real.stops.at(-1) && toMin(real.endsAt) <= 14 * 60).toBe(true);
  });
});

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));

describe('retrying a busy routing server', () => {
  const good = { code: 'Ok', routes: [{ distance: 100, duration: 120, geometry: { coordinates: [[0, 0], [0.001, 0.001]] } }] };
  const resp = (status: number, body: unknown) => ({ ok: status < 400, status, text: async () => JSON.stringify(body) });
  const A = { lat: 1, lng: 1 };
  const B = { lat: 1.001, lng: 1.001 };
  beforeEach(() => { STREET_RETRY.waitsMs = [1, 1]; });

  it('retries 429 and 5xx, then succeeds', async () => {
    let n = 0;
    global.fetch = jest.fn(async () => (++n < 3 ? resp(n === 1 ? 429 : 503, {}) : resp(200, good))) as never;
    expect((await fetchStreetRoute([A, B])).durationMinutes).toBe(2);
    expect(n).toBe(3);
  });
  it('gives up after the retries with a readable error', async () => {
    global.fetch = jest.fn(async () => resp(429, {})) as never;
    await expect(fetchStreetRoute([A, B])).rejects.toThrow(/busy or down \(HTTP 429\)/);
    expect(global.fetch).toHaveBeenCalledTimes(3);
  });
  it('does not retry a real "no route" answer', async () => {
    global.fetch = jest.fn(async () => resp(200, { code: 'NoRoute' })) as never;
    await expect(fetchStreetRoute([A, B])).rejects.toThrow(/NoRoute/);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
});
