import { buildItinerary } from '../src/core/scheduler';
import { applySwipe, createProfile } from '../src/core/scoring';
import { legsNeedingStreetRoutes, roadKey, TAXI, taxiIsMuchFaster } from '../src/core/streetRoutes';
import { formatDuration } from '../src/core/time';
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

  it('also asks for platform ways, and for lines near either end when changes are allowed', () => {
    expect(transitQuery(A, B)).toContain('way(r.r)');
    const q = transitQuery(A, B, { transfers: true });
    expect(q).toContain('(.ra;.rb;)->.r;');
    expect(q).not.toContain('rel.ra.rb->.r;');
  });
});

// A second town for changes: line 1 runs east along the equator to Stop 10 (lng 0.05),
// line 2 starts 110 m north of it and runs north to C.
const C = { lat: 0.05, lng: 0.05 };
const north = Array.from({ length: 10 }, (_, i) => node(500 + i, 0.05, { name: `North ${i}` }, 0.001 + i * 0.0055));
const northbound = north.map((s) => s.id);

describe('pickRide with one change', () => {
  it('changes lines at nearby stops when no single line goes there', () => {
    const els = [line(1, eastbound, { route: 'subway', name: 'Red line' }), line(2, northbound, { route: 'subway', name: 'Blue line' }), ...stops, ...north];
    const r = pickRide(els, A, C)!;
    expect(r).toBeDefined();
    expect(r.line).toBe('Red line');
    expect(r.alightName).toBe('Stop 10');
    expect(r.change?.ride.line).toBe('Blue line');
    expect(r.change?.ride.boardName).toBe('North 0');
    expect(r.change?.ride.alightName).toBe('North 9');
    expect(r.change!.walkMinutes).toBeGreaterThan(0);
    expect(r.change!.walkMinutes).toBeLessThan(4);
    expect(r.path[0]).toEqual(A);
    expect(r.path[r.path.length - 1]).toEqual(C);
    expect(r.linePath).toHaveLength(11);
    expect(r.change!.ride.linePath).toHaveLength(10);
    // Both rides, both waits, the change walk and penalty all count.
    expect(r.totalMinutes).toBeGreaterThan(r.rideMinutes + r.change!.ride.rideMinutes + r.waitMinutes);
    expect(rideTitle(r)).toBe('🚇 Metro: Red line, then 🚇 Metro: Blue line');
  });

  it('prefers a direct line unless changing saves real time', () => {
    const diag = [node(600, 0.0001, { name: 'Diag A' }), node(601, 0.0499, { name: 'Diag C' }, 0.0499)];
    const els = [
      line(1, eastbound, { route: 'bus', ref: '1' }),
      line(2, northbound, { route: 'bus', ref: '2' }),
      line(3, [600, 601], { route: 'bus', ref: '3' }),
      ...stops,
      ...north,
      ...diag,
    ];
    const r = pickRide(els, A, C)!;
    expect(r.line).toBe('Bus 3');
    expect(r.change).toBeUndefined();
  });

  it("doesn't change when the stops are too far apart", () => {
    const farNorth = north.map((n) => ({ ...n, lon: 0.055 }));
    const els = [line(1, eastbound, { route: 'subway', name: 'Red line' }), line(2, northbound, { route: 'subway', name: 'Blue line' }), ...stops, ...farNorth];
    expect(pickRide(els, A, { lat: 0.05, lng: 0.055 })).toBeUndefined();
  });

  it('uses the centre of a platform way', () => {
    const plat = (id: number, lng: number, name: string) => ({ type: 'way' as const, id, center: { lat: 0, lon: lng }, tags: { public_transport: 'platform', name } });
    const rel = {
      type: 'relation' as const,
      id: 9,
      tags: { type: 'route', route: 'train', ref: 'S1' },
      members: [
        { type: 'way', ref: 700, role: 'platform' },
        { type: 'way', ref: 701, role: 'platform' },
      ],
    };
    const r = pickRide([rel, plat(700, 0.0002, 'West Station'), plat(701, 0.0498, 'East Station')], A, B)!;
    expect(r.boardName).toBe('West Station');
    expect(r.alightName).toBe('East Station');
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

  it('drops operator prefixes and destinations from long names', () => {
    expect(lineLabel({ ref: '14', name: 'London Buses route 14 → Russell Square' }, 'bus')).toBe('Bus 14');
    expect(lineLabel({ ref: '4', name: 'NYCS - 4 Train' }, 'subway')).toBe('4 Train');
    expect(lineLabel({ name: 'Piccadilly line: Cockfosters → Heathrow' }, 'subway')).toBe('Piccadilly line');
    expect(lineLabel({ ref: 'RE7', name: 'Regional-Express Hamburg Hbf to Flensburg via Neumünster' }, 'train')).toBe('Train RE7');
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

  it('keeps the estimate, with a note, when no line was found', () => {
    const l = applyTransitRide(transitLeg(), null, [], []);
    expect(l.provider).toBe('estimate');
    expect(l.note).toMatch(/No line found/);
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

  it('suggests a taxi instead when it saves a lot of time over a slow line, and keeps a quick line', () => {
    const fast = pickRide([line(1, eastbound, { route: 'bus', ref: '15' }), ...stops], A, B)!;
    const road = { distanceMeters: 9000, durationMinutes: 15, geometry: [A, { lat: 0.01, lng: 0.05 }, B] };
    const taxiMin = Math.ceil(15 * TAXI.trafficFactor + TAXI.pickupMinutes);

    const slow = { ...fast, totalMinutes: 98 };
    const withSlow = buildItinerary({ ...input, transitRides: new Map([[transitKey(A, B), slow]]), streetLegs: new Map([[roadKey([A, B]), road]]) });
    const leg = withSlow.stops[0].legIn;
    expect(leg).toMatchObject({ provider: 'osrm', mode: 'transit', durationMinutes: taxiMin });
    expect(leg.ride).toBeUndefined();
    expect(leg.note).toBe(`A taxi saves about ${formatDuration(98 - taxiMin)} over the Bus 15 (1 h 38 min door to door).`);

    const quick = { ...fast, totalMinutes: taxiMin + 10 };
    const withQuick = buildItinerary({ ...input, transitRides: new Map([[transitKey(A, B), quick]]), streetLegs: new Map([[roadKey([A, B]), road]]) });
    expect(withQuick.stops[0].legIn.ride?.line).toBe('Bus 15');
  });

  it('only asks for a road route for rides long enough to compare', () => {
    const r = pickRide([line(1, eastbound, { route: 'bus', ref: '15' }), ...stops], A, B)!;
    const leg = applyTransitRide(transitLeg(), r, [], []);
    expect(legsNeedingStreetRoutes([{ ...leg, durationMinutes: 20 }], new Map())).toEqual([]);
    expect(legsNeedingStreetRoutes([{ ...leg, durationMinutes: 45 }], new Map()).map((n) => n.profile)).toEqual(['car']);
    expect(taxiIsMuchFaster(98, 24)).toBe(true);
    expect(taxiIsMuchFaster(40, 25)).toBe(false);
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

  it('draws a ride with a change as two lines joined by a short walk', () => {
    const els = [line(1, eastbound, { route: 'subway', name: 'Red line' }), line(2, northbound, { route: 'subway', name: 'Blue line' }), ...stops, ...north];
    const ride = pickRide(els, A, C)!;
    const leg = applyTransitRide({ ...transitLeg(), points: [A, C] }, ride, [], []);
    const plan = {
      settings: { startPoint: A, startPointName: 'Start', startTime: '10:00', roundTrip: false },
      stops: [{ attractionId: 'x', start: '10:40', legIn: leg }],
      endsAt: '11:30',
    } as never;
    const d = itineraryMapData(plan, new Map([['x', { id: 'x', name: 'X', location: C } as Attraction]]), []);
    expect(d.legs.map((l) => [l.mode, !!l.line])).toEqual([
      ['walk', false],
      ['transit', true],
      ['walk', false],
      ['transit', true],
      ['walk', false],
    ]);
    expect(d.legs[1].path).toHaveLength(11);
    expect(d.legs[3].path).toHaveLength(10);
    const names = d.points.filter((p) => p.kind === 'board' || p.kind === 'alight').map((p) => p.name);
    expect(names).toEqual([
      'Get on at Stop 0: Metro: Red line',
      'Get off the metro at Stop 10 (10 stops) and change to the Metro: Blue line',
      'Get on at North 0: Metro: Blue line',
      'Get off the metro at North 9 (9 stops)',
    ]);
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
