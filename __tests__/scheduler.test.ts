import { buildItinerary, nextBestReplacement, swapOptions, type PlanInput } from '../src/core/scheduler';
import { applySwipe, createProfile } from '../src/core/scoring';
import { toMinutes } from '../src/core/time';
import type {
  Attraction,
  Category,
  NeighborhoodFeature,
  OpeningHours,
  Position,
  PreferenceProfile,
  SwipeDecision,
  TripSettings,
} from '../src/core/types';
import { SEED_DESTINATIONS, SEED_FILES } from '../src/data/seed';

// ---------- Fixtures: a small made-up town on the equator (~110 m per 0.001°) ----------

function place(id: string, lng: number, opts: Partial<Attraction> & { lat?: number; cat?: Category } = {}): Attraction {
  const { lat = 0, cat = 'history', ...rest } = opts;
  return {
    id: `t:${id}`,
    destinationId: 't',
    name: id,
    categories: [cat],
    tags: [],
    description: 'Test.',
    location: { lat, lng },
    visitMinutes: { typical: 45, min: 20, max: 60 },
    cost: 0,
    indoor: false,
    hours: { alwaysOpen: true },
    source: { kind: 'seed', verified: false },
    ...rest,
  };
}

const settings = (over: Partial<TripSettings> = {}): TripSettings => ({
  destinationId: 't',
  startPoint: { lat: 0, lng: 0 },
  startPointName: 'Start',
  date: '2026-12-08', // Tuesday
  startTime: '10:00',
  endTime: '14:00',
  groupSize: 2,
  walking: 'moderate',
  budget: 'medium',
  transport: 'walk',
  interests: [],
  avoidFlaggedAreas: true,
  ...over,
});

function profileFrom(swipes: [Attraction, SwipeDecision][]): PreferenceProfile {
  return swipes.reduce((p, [a, d], i) => applySwipe(p, a, d, `t${i}`), createProfile());
}

const square = (minLng: number, minLat: number, maxLng: number, maxLat: number): Position[] => [
  [minLng, minLat],
  [maxLng, minLat],
  [maxLng, maxLat],
  [minLng, maxLat],
  [minLng, minLat],
];

function area(id: string, ring: Position[], visitorStatus: 'avoid' | 'avoid-after-dark' | 'fine', cautionLevel: 'low' | 'elevated' | 'high' = 'high'): NeighborhoodFeature {
  return {
    type: 'Feature',
    geometry: { type: 'Polygon', coordinates: [ring] },
    properties: {
      id,
      destinationId: 't',
      name: id,
      character: 'x',
      description: 'x',
      tags: [],
      visitorStatus,
      cautionLevel,
      cautionReason: 'fixture',
      statusNote: 'fixture',
      statusSources: [],
      interesting: false,
      verified: false,
    },
  };
}

const plan = (over: Partial<PlanInput> & { attractions: Attraction[]; profile: PreferenceProfile }) =>
  buildItinerary({ settings: settings(), neighborhoods: [], now: new Date('2026-12-08T09:00:00Z'), ...over });

function expectConsistentTimes(stops: ReturnType<typeof plan>['stops']) {
  let prev = -1;
  for (const st of stops) {
    const arrive = toMinutes(st.arrive);
    const start = toMinutes(st.start);
    const depart = toMinutes(st.depart);
    expect(arrive).toBeGreaterThanOrEqual(prev);
    expect(start).toBeGreaterThanOrEqual(arrive);
    expect(depart - start).toBe(st.visitMinutes + (st.spareMinutes ?? 0));
    prev = depart;
  }
}

// ---------- Tests ----------

describe('buildItinerary basics', () => {
  const line = [1, 2, 3, 4, 5].map((i) => place(`p${i}`, i * 0.002, { visitMinutes: { typical: 30, min: 15, max: 45 } })); // a straight street
  const shuffled = [line[3], line[0], line[4], line[2], line[1]];

  it('visits places along a street without backtracking (NN + 2-opt)', () => {
    const it = plan({ attractions: line, profile: profileFrom(shuffled.map((a) => [a, 'like'])) });
    expect(it.stops.map((s) => s.attractionId)).toEqual(line.map((a) => a.id));
    expectConsistentTimes(it.stops);
  });

  it('places every like in the plan or in "didn\'t fit", never neither', () => {
    const many = Array.from({ length: 12 }, (_, i) => place(`m${i}`, (i + 1) * 0.003));
    const it = plan({ attractions: many, profile: profileFrom(many.map((a) => [a, 'like'])) });
    const planned = it.stops.map((s) => s.attractionId);
    const missing = it.didNotFit.map((d) => d.attractionId);
    expect(new Set([...planned, ...missing])).toEqual(new Set(many.map((a) => a.id)));
    expect(planned.filter((id) => missing.includes(id))).toEqual([]);
    expect(it.didNotFit.every((d) => d.reason === 'not-enough-time')).toBe(true);
  });

  it('fits inside the time window', () => {
    const many = Array.from({ length: 10 }, (_, i) => place(`m${i}`, (i + 1) * 0.002));
    const it = plan({ attractions: many, profile: profileFrom(many.map((a) => [a, 'like'])) });
    expect(toMinutes(it.endsAt)).toBeLessThanOrEqual(toMinutes('14:00'));
  });

  it('includes must-dos before higher-scoring likes when time is short', () => {
    const food = Array.from({ length: 6 }, (_, i) => place(`food${i}`, (i + 1) * 0.001, { cat: 'food' }));
    const museum = place('museum', 0.004, { cat: 'museums', visitMinutes: { typical: 90, min: 60, max: 120 } });
    const swipes: [Attraction, SwipeDecision][] = [...food.map((a) => [a, 'like'] as [Attraction, SwipeDecision]), [museum, 'superlike']];
    const it = plan({
      attractions: [...food, museum],
      settings: settings({ endTime: '12:00' }),
      profile: profileFrom(swipes),
    });
    const ids = it.stops.map((s) => s.attractionId);
    expect(ids).toContain(museum.id);
    expect(it.stops.find((s) => s.attractionId === museum.id)!.mustDo).toBe(true);
    expect(it.didNotFit.length).toBeGreaterThan(0);
  });

  it('warns when a must-do cannot fit', () => {
    const huge = place('huge', 0.002, { visitMinutes: { typical: 300, min: 240, max: 360 } });
    const it = plan({ attractions: [huge], profile: profileFrom([[huge, 'superlike']]) });
    expect(it.didNotFit).toEqual([{ attractionId: huge.id, reason: 'not-enough-time', mustDo: true }]);
    expect(it.warnings.map((w) => w.code)).toContain('dropped-must-do');
  });
});

describe('pace: breathing room between stops', () => {
  const five = [1, 2, 3, 4, 5].map((i) => place(`p${i}`, 0.002 * i));
  const prof = profileFrom(five.map((a) => [a, 'like']));
  const run = (walking: TripSettings['walking']) => plan({ settings: settings({ walking }), attractions: five, profile: prof });

  it('keeps spare minutes after every stop but the last, more when relaxed', () => {
    const relaxed = run('easy');
    const packed = run('lots');
    expectConsistentTimes(relaxed.stops);
    expect(relaxed.stops.slice(0, -1).every((st) => st.spareMinutes === 20)).toBe(true);
    expect(relaxed.stops[relaxed.stops.length - 1].spareMinutes).toBe(0);
    expect(packed.stops.every((st) => !st.spareMinutes)).toBe(true);
  });

  it('fits fewer stops when relaxed, and the rest go to "didn\'t fit"', () => {
    const relaxed = run('easy');
    const packed = run('lots');
    expect(relaxed.stops.length).toBeLessThan(packed.stops.length);
    expect(relaxed.stops.length + relaxed.didNotFit.length).toBe(5);
  });
});

describe('opening hours', () => {
  const tue = (open: string, close: string): OpeningHours => ({ weekly: { tue: [{ open, close }] } });

  it('waits for or orders around opening time', () => {
    const late = place('late', 0.002, { hours: tue('11:00', '18:00') });
    const early = place('early', 0.004);
    const it = plan({ attractions: [late, early], profile: profileFrom([[late, 'like'], [early, 'like']]) });
    const lateStop = it.stops.find((s) => s.attractionId === late.id)!;
    expect(toMinutes(lateStop.start)).toBeGreaterThanOrEqual(toMinutes('11:00'));
    expectConsistentTimes(it.stops);
  });

  it('leaves out places closed during the window', () => {
    const mon = place('mon', 0.002, { hours: { weekly: { mon: [{ open: '09:00', close: '18:00' }] } } });
    const it = plan({ attractions: [mon], profile: profileFrom([[mon, 'like']]) });
    expect(it.stops).toEqual([]);
    expect(it.didNotFit[0].reason).toBe('closed-during-window');
  });

  it('respects closing time', () => {
    const closesSoon = place('soon', 0.002, { hours: tue('09:00', '10:30') });
    const far = place('far', 0.01);
    const it = plan({ attractions: [closesSoon, far], profile: profileFrom([[far, 'superlike'], [closesSoon, 'like']]) });
    const st = it.stops.find((s) => s.attractionId === closesSoon.id);
    if (st) expect(toMinutes(st.depart)).toBeLessThanOrEqual(toMinutes('10:30'));
    else expect(it.didNotFit.map((d) => d.attractionId)).toContain(closesSoon.id);
  });
});

describe('hard deadline', () => {
  const pier = { lat: 0, lng: 0.01 };
  const deadline = { kind: 'ship' as const, returnPoint: pier, returnPointName: 'Pier', at: '15:00', bufferMinutes: 60 };
  const places = Array.from({ length: 10 }, (_, i) => place(`d${i}`, i * 0.002, { lat: 0.002 }));

  it('ends at the return point before the deadline minus buffer', () => {
    const it = plan({
      attractions: places,
      settings: settings({ endTime: '23:00', deadline }),
      profile: profileFrom(places.map((a) => [a, 'like'])),
    });
    expect(it.returnLeg?.toId).toBe('__return__');
    expect(toMinutes(it.endsAt)).toBeLessThanOrEqual(toMinutes('14:00'));
    expect(it.didNotFit.length).toBeGreaterThan(0);
  });

  it('flags a tight deadline', () => {
    const it = plan({
      attractions: places,
      settings: settings({ endTime: '23:00', deadline }),
      profile: profileFrom(places.map((a) => [a, 'like'])),
    });
    if (it.slackMinutes < 15) expect(it.warnings.map((w) => w.code)).toContain('tight-deadline');
  });

  it('warns when even going straight back misses the buffer', () => {
    const it = plan({
      attractions: places,
      settings: settings({ startTime: '13:55', endTime: '23:00', deadline: { ...deadline, returnPoint: { lat: 0, lng: 0.05 } } }),
      profile: profileFrom([[places[0], 'like']]),
    });
    expect(it.warnings.map((w) => w.code)).toContain('deadline-unreachable');
  });
});

describe('meal stops at mealtimes', () => {
  const sights = Array.from({ length: 8 }, (_, i) => place(`s${i}`, (i + 1) * 0.002, { visitMinutes: { typical: 40, min: 20, max: 60 } }));
  const cafe = place('cafe', 0.008, { lat: 0.001, cat: 'food', mealStop: true });
  const meals = (it: ReturnType<typeof plan>) => it.stops.filter((s) => s.meal).map((s) => [s.meal, s.start]);

  it('adds a suggested lunch at lunchtime when the day covers it', () => {
    const it = plan({
      attractions: [...sights, cafe],
      settings: settings({ startTime: '10:00', endTime: '16:00' }),
      profile: profileFrom(sights.map((a) => [a, 'like'])),
    });
    const meal = it.stops.find((s) => s.isMealStop);
    expect(meal?.attractionId).toBe(cafe.id);
    expect(meal?.meal).toBe('lunch');
    expect(meal?.suggested).toBe(true);
    expect(toMinutes(meal!.start)).toBeGreaterThanOrEqual(toMinutes('12:00'));
    expect(toMinutes(meal!.start)).toBeLessThanOrEqual(toMinutes('14:00'));
    expectConsistentTimes(it.stops);
  });

  it('uses a liked meal place when there is one', () => {
    const it = plan({
      attractions: [...sights, cafe],
      settings: settings({ startTime: '10:00', endTime: '16:00' }),
      profile: profileFrom([...sights.slice(0, 3).map((a) => [a, 'like'] as [Attraction, SwipeDecision]), [cafe, 'like']]),
    });
    const meal = it.stops.find((s) => s.isMealStop)!;
    expect(meal.attractionId).toBe(cafe.id);
    expect(meal.suggested).toBe(false);
  });

  it('plans lunch even in a short day that spans lunchtime', () => {
    const it = plan({
      attractions: [...sights, cafe],
      settings: settings({ startTime: '11:30', endTime: '14:00' }),
      profile: profileFrom(sights.map((a) => [a, 'like'])),
    });
    expect(meals(it).map(([k]) => k)).toEqual(['lunch']);
  });

  it('skips meals when the day misses mealtimes', () => {
    const it = plan({
      attractions: [...sights, cafe],
      settings: settings({ startTime: '14:30', endTime: '18:00' }),
      profile: profileFrom(sights.map((a) => [a, 'like'])),
    });
    expect(it.stops.some((s) => s.isMealStop)).toBe(false);
    expect(it.warnings.map((w) => w.code)).not.toContain('no-meal-stop');
  });

  it('plans breakfast, lunch and dinner for a full day, each at a different place, breakfast at a café', () => {
    const food = [
      place('bistro', 0.006, { lat: 0.001, cat: 'food', mealStop: true, tags: ['restaurant'], visitMinutes: { typical: 60, min: 40, max: 90 } }),
      place('trattoria', 0.01, { lat: 0.001, cat: 'food', mealStop: true, tags: ['restaurant'], visitMinutes: { typical: 60, min: 40, max: 90 } }),
      place('coffee', 0.012, { lat: 0.001, cat: 'food', mealStop: true, tags: ['cafe'], visitMinutes: { typical: 30, min: 15, max: 60 } }),
    ];
    const it = plan({
      attractions: [...sights, ...food],
      settings: settings({ startTime: '08:00', endTime: '21:00' }),
      profile: profileFrom(sights.map((a) => [a, 'like'])),
    });
    const m = it.stops.filter((s) => s.meal);
    expect(m.map((s) => s.meal)).toEqual(['breakfast', 'lunch', 'dinner']);
    expect(new Set(m.map((s) => s.attractionId)).size).toBe(3);
    expect(m[0].attractionId).toBe('t:coffee');
    expectConsistentTimes(it.stops);
  });

  it('follows local customs: late lunch and dinner in Spain', () => {
    const resto = place('resto', 0.008, { lat: 0.001, cat: 'food', mealStop: true });
    const resto2 = place('resto2', 0.004, { lat: 0.001, cat: 'food', mealStop: true });
    const day = { attractions: [...sights, resto, resto2], profile: profileFrom(sights.map((a) => [a, 'like'])) };
    const spain = plan({ ...day, settings: settings({ startTime: '11:00', endTime: '23:30' }), country: 'Spain' });
    const [lunch, dinner] = spain.stops.filter((s) => s.meal);
    expect(lunch.meal).toBe('lunch');
    expect(toMinutes(lunch.start)).toBeGreaterThanOrEqual(toMinutes('14:00'));
    expect(dinner.meal).toBe('dinner');
    expect(toMinutes(dinner.start)).toBeGreaterThanOrEqual(toMinutes('21:00'));

    const us = plan({ ...day, settings: settings({ startTime: '11:00', endTime: '23:30' }), country: 'United States' });
    const usDinner = us.stops.find((s) => s.meal === 'dinner')!;
    expect(toMinutes(usDinner.start)).toBeLessThanOrEqual(toMinutes('20:00'));
  });

  it("doesn't pick a place for dinner that is closed at dinnertime", () => {
    const daytime = place('daytime', 0.004, { lat: 0.001, cat: 'food', mealStop: true, hours: { weekly: { tue: [{ open: '08:00', close: '17:00' }] } } });
    const it = plan({
      attractions: [...sights, daytime],
      settings: settings({ startTime: '15:00', endTime: '21:00' }),
      profile: profileFrom(sights.map((a) => [a, 'like'])),
    });
    expect(it.stops.some((s) => s.meal === 'dinner')).toBe(false);
    expect(it.warnings.find((w) => w.code === 'no-meal-stop')?.message).toMatch(/dinner/);
  });

  it('keeps the meal on time when the user reorders the day', () => {
    const first = plan({
      attractions: [...sights, cafe],
      settings: settings({ startTime: '10:00', endTime: '16:00' }),
      profile: profileFrom(sights.map((a) => [a, 'like'])),
    });
    const again = plan({
      attractions: [...sights, cafe],
      settings: settings({ startTime: '10:00', endTime: '16:00' }),
      profile: profileFrom(sights.map((a) => [a, 'like'])),
      manualOrder: first.stops.map((s) => s.attractionId),
    });
    expect(meals(again)).toEqual(meals(first));
  });
});

describe('avoid flagged areas (fixture polygons)', () => {
  // The flagged block sits between the start and the target on the same street.
  const target = place('target', 0.02);
  const block = area('block', square(0.008, -0.003, 0.012, 0.003), 'avoid');

  it('routes around a flagged area', () => {
    const it = plan({ attractions: [target], neighborhoods: [block], profile: profileFrom([[target, 'like']]) });
    expect(it.stops.map((s) => s.attractionId)).toEqual([target.id]);
    expect(it.stops[0].legIn.waypoints?.length).toBeGreaterThan(0);
  });

  it('says so instead of routing through when there is no way around', () => {
    // Start inside a hole: the flagged ring surrounds it.
    const ring: NeighborhoodFeature = {
      ...block,
      geometry: { type: 'Polygon', coordinates: [square(-0.01, -0.01, 0.01, 0.01), square(-0.003, -0.003, 0.003, 0.003)] },
    };
    const it = plan({ attractions: [target], neighborhoods: [ring], profile: profileFrom([[target, 'like']]) });
    expect(it.stops).toEqual([]);
    expect(it.didNotFit).toEqual([{ attractionId: target.id, reason: 'no-safe-route', mustDo: false }]);
    expect(it.warnings.map((w) => w.code)).toContain('no-safe-route');

    const allowed = plan({
      attractions: [target],
      neighborhoods: [ring],
      settings: settings({ avoidFlaggedAreas: false }),
      profile: profileFrom([[target, 'like']]),
    });
    expect(allowed.stops.map((s) => s.attractionId)).toEqual([target.id]);
  });

  it('leaves out places inside a flagged area, unless the user allows them', () => {
    const inside = place('inside', 0.01);
    const it = plan({ attractions: [inside], neighborhoods: [block], profile: profileFrom([[inside, 'like']]) });
    expect(it.didNotFit[0]).toMatchObject({ attractionId: inside.id, reason: 'no-safe-route' });
    const allowed = plan({
      attractions: [inside],
      neighborhoods: [block],
      settings: settings({ avoidFlaggedAreas: false }),
      profile: profileFrom([[inside, 'like']]),
    });
    expect(allowed.stops.map((s) => s.attractionId)).toEqual([inside.id]);
  });

  it('avoids "after dark" areas only after the real sunset time', () => {
    const dusk = area('dusk', square(0.008, -0.003, 0.012, 0.003), 'avoid-after-dark', 'elevated');
    const day = plan({ attractions: [target], neighborhoods: [dusk], sunsetMinutes: 17 * 60, profile: profileFrom([[target, 'like']]) });
    expect(day.stops[0].legIn.waypoints).toBeUndefined();
    const night = plan({
      attractions: [target],
      neighborhoods: [dusk],
      sunsetMinutes: 17 * 60,
      settings: settings({ startTime: '18:00', endTime: '21:00' }),
      profile: profileFrom([[target, 'like']]),
    });
    expect(night.stops[0].legIn.waypoints?.length).toBeGreaterThan(0);
    expect(night.sunsetMinutes).toBe(17 * 60);
  });

  it('warns about elevated-caution areas along the route', () => {
    const lively = area('Lively Quarter', square(0.008, -0.003, 0.012, 0.003), 'fine', 'elevated');
    const it = plan({ attractions: [target], neighborhoods: [lively], profile: profileFrom([[target, 'like']]) });
    const w = it.warnings.find((x) => x.code === 'elevated-caution-on-route');
    expect(w?.message).toMatch(/Lively Quarter/);
  });
});

describe('interesting neighborhoods', () => {
  it('prefers the order whose walks pass through interesting areas', () => {
    const north = place('z-north', 0, { lat: 0.003 });
    const south = place('a-south', 0, { lat: -0.003 });
    const profile = profileFrom([[north, 'like'], [south, 'like']]);
    // One-way days: on a round trip both directions walk the same streets.
    const oneWay = settings({ roundTrip: false });
    const plain = plan({ attractions: [north, south], profile, settings: oneWay });
    expect(plain.stops[0].attractionId).toBe(south.id); // tie broken by id
    const pretty = area('Old Quarter', square(-0.001, 0.0005, 0.001, 0.0035), 'fine', 'low');
    pretty.properties.interesting = true;
    const leaning = plan({ attractions: [north, south], neighborhoods: [pretty], profile, settings: oneWay });
    expect(leaning.stops[0].attractionId).toBe(north.id);
  });
});

describe('edits: swap in and remove', () => {
  const many = Array.from({ length: 10 }, (_, i) => place(`e${i}`, (i + 1) * 0.003));
  const profile = profileFrom(many.map((a) => [a, 'like']));

  it('swapping in a place that did not fit puts it in the plan', () => {
    const first = plan({ attractions: many, profile });
    const out = first.didNotFit[0].attractionId;
    const swapped = plan({ attractions: many, profile, pinnedIds: [out] });
    expect(swapped.stops.map((s) => s.attractionId)).toContain(out);
    // Something else made room, and it is listed, not lost.
    const all = new Set([...swapped.stops.map((s) => s.attractionId), ...swapped.didNotFit.map((d) => d.attractionId)]);
    expect(all.size).toBe(many.length);
  });

  it('removed places are listed as removed', () => {
    const first = plan({ attractions: many, profile });
    const gone = first.stops[0].attractionId;
    const after = plan({ attractions: many, profile, removedIds: [gone] });
    expect(after.stops.map((s) => s.attractionId)).not.toContain(gone);
    expect(after.didNotFit).toContainEqual({ attractionId: gone, reason: 'removed-by-user', mustDo: false });
  });

  it('is deterministic', () => {
    const a = plan({ attractions: many, profile });
    const b = plan({ attractions: many, profile });
    expect(a.stops).toEqual(b.stops);
  });
});

describe('edits: your own order', () => {
  const line = [1, 2, 3, 4].map((i) => place(`o${i}`, i * 0.002, { visitMinutes: { typical: 30, min: 15, max: 45 } }));
  const profile = profileFrom(line.map((a) => [a, 'like']));

  it('keeps a manual order instead of re-optimizing it', () => {
    const auto = plan({ attractions: line, profile });
    expect(auto.stops.map((s) => s.attractionId)).toEqual(line.map((a) => a.id));
    const mine = [line[2].id, line[0].id, line[1].id, line[3].id];
    const it = plan({ attractions: line, profile, manualOrder: mine });
    expect(it.stops.map((s) => s.attractionId)).toEqual(mine);
    expectConsistentTimes(it.stops);
  });

  it('inserts a swapped-in place where it costs least, keeping the rest in order', () => {
    const extra = place('extra', 0.005, { visitMinutes: { typical: 20, min: 10, max: 30 } });
    const mine = [line[0].id, line[1].id, line[2].id, line[3].id];
    const it = plan({ attractions: [...line, extra], profile, manualOrder: mine, pinnedIds: [extra.id] });
    const ids = it.stops.map((s) => s.attractionId);
    expect(ids).toEqual([line[0].id, line[1].id, extra.id, line[2].id, line[3].id]);
    expect(it.stops.find((s) => s.attractionId === extra.id)!.suggested).toBe(false);
  });

  it('drops from the end (and says so) when the order no longer fits', () => {
    const it = plan({
      attractions: line,
      profile,
      settings: settings({ endTime: '11:30' }),
      manualOrder: [line[3].id, line[2].id, line[1].id, line[0].id],
    });
    const ids = it.stops.map((s) => s.attractionId);
    expect(ids[0]).toBe(line[3].id);
    expect(it.didNotFit.length).toBeGreaterThan(0);
    expect(new Set([...ids, ...it.didNotFit.map((d) => d.attractionId)])).toEqual(new Set(line.map((a) => a.id)));
    expect(toMinutes(it.endsAt)).toBeLessThanOrEqual(toMinutes('11:30'));
  });

  it('reports a stop that would be closed by the time you get there', () => {
    const early = place('early', 0.002, { hours: { weekly: { tue: [{ open: '09:00', close: '10:20' }] } } });
    const slow = place('slow', 0.004, { visitMinutes: { typical: 60, min: 30, max: 90 } });
    const p = profileFrom([[early, 'like'], [slow, 'like']]);
    const it = plan({ attractions: [early, slow], profile: p, manualOrder: [slow.id, early.id] });
    expect(it.didNotFit).toContainEqual({ attractionId: early.id, reason: 'closed-at-that-time', mustDo: false });
  });
});

describe('swap for the next-best option', () => {
  const many = Array.from({ length: 10 }, (_, i) =>
    place(`n${i}`, (i + 1) * 0.003, { cat: i % 2 ? 'art' : 'history' }),
  );
  it('prefers the best liked place that did not fit', () => {
    const profile = profileFrom(many.map((a) => [a, 'like']));
    const first = plan({ attractions: many, profile });
    const out = first.didNotFit.filter((d) => d.reason === 'not-enough-time').map((d) => d.attractionId);
    const next = nextBestReplacement(first, first.stops[0].attractionId, { attractions: many, profile, neighborhoods: [] });
    expect(out).toContain(next);
  });

  it('falls back to an unswiped place near the stop being replaced', () => {
    const near = place('near', 0.0035, { cat: 'history' });
    const far = place('far', 0.03, { cat: 'history' });
    const liked = many.slice(0, 2);
    const profile = profileFrom(liked.map((a) => [a, 'like']));
    const first = plan({ attractions: [...liked, near, far], profile });
    expect(first.didNotFit).toEqual([]);
    const next = nextBestReplacement(first, liked[0].id, { attractions: [...liked, near, far], profile, neighborhoods: [] });
    expect(next).toBe(near.id);
  });
});

describe('swap choices', () => {
  const many = Array.from({ length: 10 }, (_, i) =>
    place(`c${i}`, (i + 1) * 0.003, { cat: i % 2 ? 'art' : 'history' }),
  );
  it('lists every liked place that did not fit first, then new ideas, without plan stops', () => {
    const liked = many.slice(0, 8);
    const profile = profileFrom(liked.map((a) => [a, 'like']));
    const first = plan({ attractions: many, profile });
    const out = first.didNotFit.filter((d) => d.reason === 'not-enough-time').map((d) => d.attractionId);
    expect(out.length).toBeGreaterThan(0);
    const stopId = first.stops[0].attractionId;
    const opts = swapOptions(first, stopId, { attractions: many, profile, neighborhoods: [] });
    const likedOpts = opts.filter((o) => o.source === 'liked').map((o) => o.attractionId);
    expect(new Set(likedOpts)).toEqual(new Set(out));
    expect(opts.slice(0, likedOpts.length).every((o) => o.source === 'liked')).toBe(true);
    expect(opts.some((o) => o.source === 'new')).toBe(true);
    const inPlan = new Set(first.stops.map((st) => st.attractionId));
    expect(opts.some((o) => inPlan.has(o.attractionId))).toBe(false);
    expect(opts.every((o) => typeof o.km === 'number')).toBe(true);
    expect(opts[0].attractionId).toBe(nextBestReplacement(first, stopId, { attractions: many, profile, neighborhoods: [] }));
  });

  it('caps the new ideas', () => {
    const liked = many.slice(0, 1);
    const profile = profileFrom(liked.map((a) => [a, 'like']));
    const first = plan({ attractions: many, profile });
    const opts = swapOptions(first, liked[0].id, { attractions: many, profile, neighborhoods: [] }, 3);
    expect(opts.filter((o) => o.source === 'new')).toHaveLength(3);
  });
});

describe('seed data smoke tests', () => {
  it('plans a Lisbon afternoon from real seed data', () => {
    const dest = SEED_DESTINATIONS.destinations.find((d) => d.id === 'lisbon')!;
    const { attractions, neighborhoods } = SEED_FILES.lisbon;
    const ids = ['castelo-sao-jorge', 'miradouro-santa-luzia', 'se-de-lisboa', 'praca-do-comercio', 'a-brasileira', 'time-out-market', 'convento-do-carmo', 'jeronimos'];
    const pick = ids.map((id) => attractions.attractions.find((a) => a.id === `lisbon:${id}`)!);
    const profile = profileFrom(pick.map((a, i) => [a, i === 0 ? 'superlike' : 'like']));
    const it = buildItinerary({
      settings: settings({
        destinationId: 'lisbon',
        startPoint: dest.presetPoints.find((p) => p.kind === 'city-center')!.location,
        startTime: '10:00',
        endTime: '17:00',
      }),
      attractions: attractions.attractions,
      neighborhoods: neighborhoods.features,
      profile,
    });
    expect(it.stops.length).toBeGreaterThanOrEqual(5);
    expect(it.stops[0]).toBeDefined();
    expect(it.stops.some((s) => s.attractionId === 'lisbon:castelo-sao-jorge')).toBe(true);
    expect(it.stops.some((s) => s.isMealStop)).toBe(true);
    expect(new Set([...it.stops.map((s) => s.attractionId), ...it.didNotFit.map((d) => d.attractionId)])).toEqual(
      new Set([...pick.map((a) => a.id), ...it.stops.filter((s) => s.suggested).map((s) => s.attractionId)]),
    );
    expectConsistentTimes(it.stops);
  });

  it('gets a Key West cruise passenger back to the pier in time', () => {
    const dest = SEED_DESTINATIONS.destinations.find((d) => d.id === 'key-west')!;
    const { attractions, neighborhoods } = SEED_FILES['key-west'];
    const pier = dest.presetPoints.find((p) => p.id === 'key-west:mallory-pier')!;
    const pick = attractions.attractions.filter((a) => a.neighborhoodId && a.neighborhoodId !== 'key-west:new-town-atlantic').slice(0, 10);
    const it = buildItinerary({
      settings: settings({
        destinationId: 'key-west',
        startPoint: pier.location,
        startTime: '09:00',
        endTime: '23:00',
        deadline: { kind: 'ship', returnPoint: pier.location, returnPointName: pier.name, at: '16:30', bufferMinutes: 60 },
      }),
      attractions: attractions.attractions,
      neighborhoods: neighborhoods.features,
      profile: profileFrom(pick.map((a) => [a, 'like'])),
    });
    expect(toMinutes(it.endsAt)).toBeLessThanOrEqual(toMinutes('15:30'));
    expect(it.returnLeg).toBeDefined();
    expect(it.stops.length).toBeGreaterThanOrEqual(4);
  });
});

describe('round trip and stop order', () => {
  const short = { visitMinutes: { typical: 20, min: 10, max: 30 } };
  const legMinutes = (it: ReturnType<typeof plan>) =>
    it.stops.reduce((m, st) => m + st.legIn.durationMinutes, 0) + (it.returnLeg?.durationMinutes ?? 0);

  it('ends back at the start point by default', () => {
    const a = place('a', 0.004, short);
    const it = plan({ attractions: [a], profile: profileFrom([[a, 'like']]) });
    expect(it.returnLeg?.toId).toBe('__return__');
    expect(it.returnLeg?.durationMinutes).toBeGreaterThan(0);
    // The day ends when you are back, not when the last stop ends.
    expect(toMinutes(it.endsAt)).toBe(toMinutes(it.stops[0].depart) + it.returnLeg!.durationMinutes);
  });

  it('ends at the last stop when the round trip is turned off', () => {
    const a = place('a', 0.004, short);
    const it = plan({ attractions: [a], profile: profileFrom([[a, 'like']]), settings: settings({ roundTrip: false }) });
    expect(it.returnLeg).toBeUndefined();
    expect(it.endsAt).toBe(it.stops[0].depart);
  });

  it('a deadline return point wins over the start point', () => {
    const a = place('a', 0.004, short);
    const deadline = { kind: 'ship' as const, returnPoint: { lat: 0, lng: 0.01 }, returnPointName: 'Pier', at: '16:00', bufferMinutes: 30 };
    const it = plan({ attractions: [a], profile: profileFrom([[a, 'like']]), settings: settings({ deadline }) });
    expect(it.returnLeg).toBeDefined();
    // a (0.004) to the pier (0.01) is farther than a back to the start.
    expect(it.returnLeg!.durationMinutes).toBeGreaterThan(it.stops[0].legIn.durationMinutes);
  });

  it('orders a loop with the walk home in mind', () => {
    // Two stops just west of the start, two far east. The shortest loop does
    // each pair back to back instead of zig-zagging across the start.
    const pts = [
      place('w1', -0.002, { ...short, lat: 0.001 }),
      place('w2', -0.002, { ...short, lat: -0.001 }),
      place('e1', 0.012, { ...short, lat: 0.002 }),
      place('e2', 0.012, { ...short, lat: -0.002 }),
    ];
    const profile = profileFrom(pts.map((a) => [a, 'like']));
    const it = plan({ attractions: pts, profile, settings: settings({ endTime: '18:00' }) });
    expect(it.stops).toHaveLength(4);
    // The east pair is visited back to back, and so is the west pair (no zig-zag).
    const order = it.stops.map((st) => st.attractionId.slice(2, 3)).join('');
    expect(['wwee', 'eeww']).toContain(order);
  });

  it('finds the best order of all on small days, not just a greedy one', () => {
    // Greedy from the start takes the closest stop first (n1, just west),
    // then has to cross back over the start to the eastern line. Going east
    // first and picking n1 up on the way home is shorter.
    const pts = [
      place('n1', -0.001, short),
      place('e1', 0.003, short),
      place('e2', 0.006, short),
      place('e3', 0.009, short),
    ];
    const profile = profileFrom(pts.map((a) => [a, 'like']));
    const it = plan({ attractions: pts, profile, settings: settings({ endTime: '18:00' }) });
    const ids = it.stops.map((st) => st.attractionId);
    expect(ids).toHaveLength(4);
    // Try every order and check none is shorter on foot.
    const perms = (xs: string[]): string[][] =>
      xs.length <= 1 ? [xs] : xs.flatMap((x, i) => perms([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p]));
    const byId = new Map(pts.map((p) => [p.id, p]));
    const km = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => Math.hypot(a.lat - b.lat, a.lng - b.lng);
    const start = { lat: 0, lng: 0 };
    const loop = (o: string[]) => {
      let d = 0;
      let prev = start;
      for (const id of o) {
        d += km(prev, byId.get(id)!.location);
        prev = byId.get(id)!.location;
      }
      return d + km(prev, start);
    };
    const best = Math.min(...perms(pts.map((p) => p.id)).map(loop));
    expect(loop(ids)).toBeCloseTo(best, 9);
    expect(legMinutes(it)).toBeGreaterThan(0);
  });

  it('still respects opening hours when ordering the loop', () => {
    // 'late' only opens at 12:00, so it can't come first even though it is on the way.
    const late = place('late', 0.003, { ...short, hours: { weekly: { tue: [{ open: '12:00', close: '18:00' }] } } });
    const early = place('early', 0.006, short);
    const profile = profileFrom([[late, 'like'], [early, 'like']]);
    const it = plan({ attractions: [late, early], profile, settings: settings({ endTime: '18:00' }) });
    const lateStop = it.stops.find((st) => st.attractionId === late.id)!;
    expect(toMinutes(lateStop.start)).toBeGreaterThanOrEqual(toMinutes('12:00'));
  });
});
