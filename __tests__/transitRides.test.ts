import { buildItinerary } from '../src/core/scheduler';
import { applySwipe, createProfile } from '../src/core/scoring';
import { applyTransitRide, legsNeedingRides, lineLabel, modeWord, pickRide, rideTitle, transitKey, transitQuery } from '../src/core/transitRides';
import { itineraryMapData } from '../src/core/mapHtml';
import type { AreaGeometry, Attraction, NeighborhoodFeature, RouteLeg, TripSettings } from '../src/core/types';

// A made-up town on the equator: 0.001° is about 111 m.
const A = { lat: 0, lng: 0 };
const B = { lat: 0, lng: 0.05 }; // about 5.6 km east

const node = (id: number, lng: number, tags: Record<string, string> = {}, lat = 0) => ({ type: 'node' as const, id, lat, lon: lng, tags });
/** A line along the equator with stops every 0.005° (about 550 m). */
function line(id: number, stopIds: number[], tags: Record<string, string>, role = 'stop') {
  return {
    type: 'relation' as const,
    id,
    tags: { type: 'route', ...tags },
    members: [{ type: 'way', ref: 999, role: '' }, ...stopIds.map((ref) => ({ type: 'node', ref, role }))],
  };
}
const stops = Array.from({ length: 11 }, (_, i) => node(100 + i, i * 0.005, { name: `Stop ${i}` }));
const eastbound = stops.map((s) => s.id);

describe('transitQuery', () => {
  it('asks for lines near both ends and their stops', () => {
    const q = transitQuery(A, B);
    expect(q).toContain('rel.ra.rb->.r;');
    expect(q).toContain('node(r.r);');
    expect(q).toContain('around:650,0.000000,0.050000');
    expect(q).toMatch(/route~"\^\(subway\|.*bus.*\)\$"/);
  });
});

describe('pickRide', () => {
  it('finds a direct line, boarding near the start and getting off near the end', () => {
    const r = pickRide([line(1, eastbound, { route: 'bus', ref: '15', to: 'East End' }), ...stops], A, B)!;
    expect(r).toBeDefined();
    expect(r.line).toBe('Bus 15');
    expect(r.towards).toBe('East End');
    expect(r.boardName).toBe('Stop 0');
    expect(r.alightName).toBe('Stop 10');
    expect(r.stopCount).toBe(10);
    expect(r.path[0]).toEqual(A);
    expect(r.path[r.path.length - 1]).toEqual(B);
    expect(r.path).toHaveLength(13);
    // 5.6 km at 13 km/h x 1.2 ≈ 31 min, + 7 min wait, walks of a minute or so.
    expect(r.rideMinutes).toBeGreaterThan(25);
    expect(r.rideMinutes).toBeLessThan(35);
    expect(r.waitMinutes).toBe(7);
  });

  it('ignores a line going the wrong way', () => {
    const westbound = [...eastbound].reverse();
    expect(pickRide([line(1, westbound, { route: 'bus', ref: '15' }), ...stops], A, B)).toBeUndefined();
  });

  it('picks the quickest of several lines', () => {
    const r = pickRide(
      [line(1, eastbound, { route: 'bus', ref: '15' }), line(2, [100, 105, 110], { route: 'subway', name: 'Jubilee line: West → East' }), ...stops],
      A,
      B,
    )!;
    expect(r.vehicle).toBe('subway');
    expect(r.line).toBe('Jubilee line');
    expect(r.stopCount).toBe(2);
  });

  it('uses platforms when a line has no stop positions, and finds a name nearby when a stop has none', () => {
    const unnamed = [node(200, 0.0001), node(201, 0.0499)];
    const named = [node(300, 0.0002, { name: 'Pier' }), node(301, 0.0498, { name: 'Market' })];
    const r = pickRide([line(1, [200, 201], { route: 'tram', ref: '28' }, 'platform'), ...unnamed, ...named], A, B)!;
    expect(r.line).toBe('Tram 28');
    expect(r.boardName).toBe('Pier');
    expect(r.alightName).toBe('Market');
  });

  it('skips stops farther than the search radius', () => {
    const far = [node(400, -0.01), node(401, 0.06)];
    expect(pickRide([line(1, [400, 401], { route: 'bus', ref: '1' }), ...far], A, B)).toBeUndefined();
  });

  it("doesn't suggest a ride slower than walking", () => {
    const near = { lat: 0, lng: 0.006 };
    const r = pickRide([line(1, [100, 101], { route: 'ferry', ref: 'F' }), ...stops], A, near);
    expect(r).toBeUndefined();
  });
});

describe('rideTitle and modeWord', () => {
  it('always names the kind of vehicle, the line and the direction', () => {
    expect(rideTitle({ vehicle: 'bus', line: 'Bus 15', towards: 'East End' })).toBe('🚌 Bus 15 towards East End');
    expect(rideTitle({ vehicle: 'subway', line: 'Jubilee line', network: 'London Underground', towards: 'Stratford' })).toBe(
      '🚇 Underground: Jubilee line towards Stratford',
    );
    expect(rideTitle({ vehicle: 'subway', line: 'Linha Azul', network: 'Metropolitano de Lisboa' })).toBe('🚇 Metropolitano: Linha Azul');
    expect(rideTitle({ vehicle: 'tram', line: 'Tram 28E' })).toBe('🚊 Tram 28E');
    expect(rideTitle({ vehicle: 'train', line: 'Elizabeth line' })).toBe('🚆 Train: Elizabeth line');
  });

  it('uses the local metro name only when the network says so', () => {
    expect(modeWord({ vehicle: 'subway' })).toBe('Metro');
    expect(modeWord({ vehicle: 'subway', network: 'BVG U-Bahn' })).toBe('U-Bahn');
    expect(modeWord({ vehicle: 'bus', network: 'London Underground' })).toBe('Bus');
  });

  it('keeps the network from OSM', () => {
    const r = pickRide([line(1, eastbound, { route: 'subway', name: 'Jubilee line', network: 'London Underground' }), ...stops], A, B)!;
    expect(r.network).toBe('London Underground');
  });
});

describe('lineLabel', () => {
  it('keeps names that already include the ref', () => {
    expect(lineLabel({ ref: 'U2', name: 'U2: Pankow => Ruhleben' }, 'subway')).toBe('U2');
    expect(lineLabel({ ref: '28E' }, 'tram')).toBe('Tram 28E');
    expect(lineLabel({}, 'ferry')).toBe('Ferry');
  });
});

const transitLeg = (): RouteLeg => ({
  fromId: 'a',
  toId: 'b',
  mode: 'transit',
  distanceMeters: 7000,
  durationMinutes: 33,
  provider: 'estimate',
  points: [A, B],
});

describe('applyTransitRide', () => {
  const ride = pickRide([line(1, eastbound, { route: 'bus', ref: '15' }), ...stops], A, B)!;

  it('replaces the estimate with the real ride', () => {
    const l = applyTransitRide(transitLeg(), ride, [], []);
    expect(l.provider).toBe('osm-transit');
    expect(l.ride).toBe(ride);
    expect(l.durationMinutes).toBe(Math.ceil(ride.totalMinutes));
    expect(l.geometry).toEqual(ride.path);
  });

  it('keeps the estimate, with a note, when no direct line was found', () => {
    const l = applyTransitRide(transitLeg(), null, [], []);
    expect(l.provider).toBe('estimate');
    expect(l.note).toMatch(/No direct line/);
  });

  it('keeps the estimate when the walk to the stop crosses a flagged area', () => {
    // Board at (0, 0) is the start itself, so put the flagged box between the last stop and B.
    const offset = { ...ride, alight: { lat: 0.003, lng: 0.05 } };
    const box: AreaGeometry = { type: 'Polygon', coordinates: [[[0.049, 0.001], [0.051, 0.001], [0.051, 0.002], [0.049, 0.002], [0.049, 0.001]]] };
    const l = applyTransitRide(transitLeg(), offset, [box], []);
    expect(l.provider).toBe('estimate');
    expect(l.note).toMatch(/flagged/);
  });
});

describe('legsNeedingRides', () => {
  it('lists transit legs not looked up yet, once each', () => {
    const legs = [transitLeg(), transitLeg(), { ...transitLeg(), mode: 'walk' as const }];
    expect(legsNeedingRides(legs, new Map())).toEqual([{ key: transitKey(A, B), from: A, to: B }]);
    expect(legsNeedingRides(legs, new Map([[transitKey(A, B), null]]))).toEqual([]);
  });
});

describe('scheduler with real rides', () => {
  const far: Attraction = {
    id: 't:far',
    destinationId: 't',
    name: 'far',
    categories: ['history'],
    tags: [],
    description: 'x',
    location: B,
    visitMinutes: { typical: 45, min: 20, max: 60 },
    cost: 0,
    indoor: false,
    hours: { alwaysOpen: true },
    source: { kind: 'seed', verified: false },
  };
  const settings: TripSettings = {
    destinationId: 't',
    startPoint: A,
    startPointName: 'Start',
    date: '2026-12-08',
    startTime: '10:00',
    endTime: '16:00',
    groupSize: 1,
    walking: 'moderate',
    budget: 'medium',
    transport: 'walk+transit',
    interests: [],
    avoidFlaggedAreas: true,
    roundTrip: false,
  };
  const input = {
    settings,
    attractions: [far],
    neighborhoods: [] as NeighborhoodFeature[],
    profile: applySwipe(createProfile(), far, 'like', 't0'),
  };

  it('times the leg with the ride and shows the line', () => {
    const before = buildItinerary(input);
    expect(before.stops[0].legIn.mode).toBe('transit');
    expect(before.stops[0].legIn.points).toEqual([A, B]);
    const ride = pickRide([line(1, eastbound, { route: 'bus', ref: '15' }), ...stops], A, B)!;
    const after = buildItinerary({ ...input, transitRides: new Map([[transitKey(A, B), ride]]) });
    expect(after.stops[0].legIn.ride?.line).toBe('Bus 15');
    expect(after.stops[0].legIn.durationMinutes).toBe(Math.ceil(ride.totalMinutes));
  });
});

describe('map', () => {
  it('draws a real ride as walk, line, walk, with markers where to get on and off', () => {
    const ride = pickRide([line(1, eastbound, { route: 'bus', ref: '15', to: 'East End' }), ...stops], A, B)!;
    const leg = applyTransitRide(transitLeg(), ride, [], []);
    const plan = {
      settings: { startPoint: A, startPointName: 'Start', startTime: '10:00', roundTrip: false },
      stops: [{ attractionId: 'x', start: '10:40', legIn: leg }],
      endsAt: '11:30',
    } as never;
    const byId = new Map([['x', { id: 'x', name: 'X', location: B } as Attraction]]);
    const d = itineraryMapData(plan, byId, []);
    expect(d.legs.map((l) => [l.mode, !!l.line])).toEqual([
      ['walk', false],
      ['transit', true],
      ['walk', false],
    ]);
    expect(d.legs[1].path).toHaveLength(11);
    const board = d.points.find((p) => p.kind === 'board')!;
    expect(board.label).toBe('🚌');
    expect(board.name).toBe('Get on at Stop 0: Bus 15 towards East End');
    expect(d.points.find((p) => p.kind === 'alight')!.name).toBe('Get off the bus at Stop 10 (10 stops)');
  });

  it('keeps an estimate as one dashed leg', () => {
    const plan = {
      settings: { startPoint: A, startPointName: 'Start', startTime: '10:00', roundTrip: false },
      stops: [{ attractionId: 'x', start: '10:40', legIn: transitLeg() }],
      endsAt: '11:30',
    } as never;
    const d = itineraryMapData(plan, new Map([['x', { id: 'x', name: 'X', location: B } as Attraction]]), []);
    expect(d.legs).toEqual([{ path: [A, B], mode: 'transit' }]);
    expect(d.points.some((p) => p.kind === 'board')).toBe(false);
  });
});
