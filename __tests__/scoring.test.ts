import { rankDeck } from '../src/core/deck';
import { canVisitDuring, isOpenAt, openIntervals } from '../src/core/hours';
import {
  applySwipe,
  canBuild,
  createProfile,
  eligibleForTrip,
  likedIds,
  mustDoIds,
  rebuildProfile,
  scoreAttraction,
  undoLastSwipe,
  type ScoreContext,
} from '../src/core/scoring';
import { dayOfWeek, effectiveEndMinutes, fromMinutes, nowInZone, toMinutes } from '../src/core/time';
import type { Attraction, Category, TripSettings } from '../src/core/types';
import { SEED_FILES } from '../src/data/seed';

function make(id: string, categories: Category[], extra: Partial<Attraction> = {}): Attraction {
  return {
    id: `test:${id}`,
    destinationId: 'test',
    name: id,
    categories,
    tags: [],
    description: 'Test.',
    location: { lat: 0, lng: 0 },
    visitMinutes: { typical: 60, min: 30, max: 90 },
    cost: 1,
    indoor: false,
    hours: { alwaysOpen: true },
    source: { kind: 'seed', verified: false },
    ...extra,
  };
}

const ctx: ScoreContext = {
  start: { lat: 0, lng: 0 },
  walking: 'moderate',
  transport: 'walk',
  budget: 'medium',
  rainExpected: false,
};

describe('time helpers', () => {
  it('converts HH:MM both ways', () => {
    expect(toMinutes('09:30')).toBe(570);
    expect(fromMinutes(570)).toBe('09:30');
    expect(fromMinutes(1500)).toBe('01:00');
  });
  it('knows the day of week', () => {
    expect(dayOfWeek('2026-12-08')).toBe('tue');
    expect(dayOfWeek('2026-12-13')).toBe('sun');
  });
  it('uses deadline minus buffer as the end', () => {
    expect(
      effectiveEndMinutes({
        startTime: '10:00',
        endTime: '22:00',
        deadline: { kind: 'ship', at: '17:00', bufferMinutes: 60, returnPoint: { lat: 0, lng: 0 }, returnPointName: 'Pier' },
      }),
    ).toBe(toMinutes('16:00'));
  });
  it('handles an end time past midnight', () => {
    expect(effectiveEndMinutes({ startTime: '20:00', endTime: '01:00' })).toBe(25 * 60);
  });
  it('reads the clock in another zone', () => {
    const t = nowInZone('America/New_York', new Date('2026-12-09T02:00:00Z'));
    expect(t).toEqual({ date: '2026-12-08', time: '21:00' });
  });
});

describe('opening hours', () => {
  const museum = { weekly: { tue: [{ open: '10:00', close: '18:00' }] } };
  const bar = { weekly: { mon: [{ open: '18:00', close: '04:00' }] } };

  it('is open only on listed days', () => {
    expect(isOpenAt(museum, '2026-12-08', toMinutes('11:00'))).toBe(true); // Tuesday
    expect(isOpenAt(museum, '2026-12-07', toMinutes('11:00'))).toBe(false); // Monday
  });
  it('carries overnight hours into the next morning', () => {
    expect(openIntervals(bar, '2026-12-08')).toEqual([{ start: 0, end: 240 }]);
    expect(isOpenAt(bar, '2026-12-07', toMinutes('23:00'))).toBe(true);
  });
  it('requires a minimum visit to fit inside the window', () => {
    const w = { start: toMinutes('17:30'), end: toMinutes('20:00') };
    expect(canVisitDuring(museum, '2026-12-08', w, 30)).toBe(true);
    expect(canVisitDuring(museum, '2026-12-08', w, 45)).toBe(false);
  });
});

describe('preference profile', () => {
  const food = make('food', ['food', 'local-markets'], { tags: ['market'] });
  const museum = make('museum', ['museums']);
  const byId = new Map([food, museum].map((a) => [a.id, a]));

  it('seeds weights from interest chips', () => {
    expect(createProfile(['art', 'food']).categoryWeights).toEqual({ art: 2, food: 2 });
  });

  it('likes raise primary fully, secondary and tags by half', () => {
    const p = applySwipe(createProfile(), food, 'like');
    expect(p.categoryWeights.food).toBe(1);
    expect(p.categoryWeights['local-markets']).toBe(0.5);
    expect(p.tagWeights.market).toBe(0.5);
  });

  it('superlike counts double and marks a must-do', () => {
    const p = applySwipe(createProfile(), food, 'superlike');
    expect(p.categoryWeights.food).toBe(2);
    expect(mustDoIds(p)).toEqual([food.id]);
  });

  it('dislike lowers weights', () => {
    const p = applySwipe(createProfile(), museum, 'dislike');
    expect(p.categoryWeights.museums).toBeLessThan(0);
    expect(likedIds(p)).toEqual([]);
  });

  it('undo restores the exact previous profile', () => {
    const p1 = applySwipe(createProfile(['food']), food, 'like', 't1');
    const p2 = applySwipe(p1, museum, 'superlike', 't2');
    expect(undoLastSwipe(p2, ['food'], byId)).toEqual(p1);
  });

  it('rebuilds from the swipe log', () => {
    const p = applySwipe(applySwipe(createProfile(), food, 'like', 'a'), museum, 'dislike', 'b');
    expect(rebuildProfile([], p.swipes, byId)).toEqual(p);
  });

  it('allows building after 5 likes', () => {
    let p = createProfile();
    for (let i = 0; i < 4; i++) p = applySwipe(p, make(`x${i}`, ['art']), 'like');
    expect(canBuild(p)).toBe(false);
    p = applySwipe(p, make('x4', ['art']), 'superlike');
    expect(canBuild(p)).toBe(true);
  });
});

describe('scoring context', () => {
  const p = createProfile();
  it('boosts indoor places when rain is forecast', () => {
    const indoor = make('in', ['museums'], { indoor: true });
    const outdoor = make('out', ['nature']);
    const rainy = { ...ctx, rainExpected: true };
    expect(scoreAttraction(p, indoor, rainy).total).toBeGreaterThan(scoreAttraction(p, outdoor, rainy).total);
  });
  it('penalizes places above the budget', () => {
    const pricey = make('pricey', ['food'], { cost: 3 });
    expect(scoreAttraction(p, pricey, { ...ctx, budget: 'low' }).budget).toBeLessThan(0);
    expect(scoreAttraction(p, pricey, { ...ctx, budget: 'high' }).budget).toBe(0);
  });
  it('penalizes far places more for walkers than for transit users', () => {
    const far = make('far', ['nature'], { location: { lat: 0.05, lng: 0 } }); // ~7 km walk
    const walk = scoreAttraction(p, far, ctx).distance;
    const transit = scoreAttraction(p, far, { ...ctx, transport: 'walk+transit' }).distance;
    expect(walk).toBeLessThan(transit);
    expect(transit).toBeLessThan(0);
  });
});

describe('deck ranking', () => {
  const cards: Attraction[] = [
    ...['a', 'b', 'c', 'd', 'e', 'f'].map((n) => make(`food-${n}`, ['food'])),
    make('museum', ['museums']),
    make('beach', ['beaches']),
    make('art', ['art']),
  ];
  const byId = new Map(cards.map((a) => [a.id, a]));

  it('puts liked categories first (with damping and variety off)', () => {
    const p = createProfile(['food']);
    const ranked = rankDeck(cards, p, ctx, { swipedCount: 0, varietyEvery: 0, streakPenalty: 0 });
    expect(ranked.slice(0, 6).every((r) => r.attraction.categories[0] === 'food')).toBe(true);
  });

  it('damps long streaks from one category', () => {
    let p = createProfile(['food']);
    p = applySwipe(p, byId.get('test:food-a')!, 'like');
    p = applySwipe(p, byId.get('test:food-b')!, 'like');
    const rest = cards.filter((c) => !['test:food-a', 'test:food-b'].includes(c.id));
    // Food weight is 2 + 1 + 1 = 4; after two food cards in a row the penalty (1.5 x 1) is
    // not enough to beat a 0-weight category, so food continues...
    const r1 = rankDeck(rest, p, ctx, { swipedCount: 2, varietyEvery: 0 }, byId);
    expect(r1[0].attraction.categories[0]).toBe('food');
    // ...but the streak keeps growing and soon another category gets a turn.
    expect(r1.slice(0, 5).some((r) => r.attraction.categories[0] !== 'food')).toBe(true);
  });

  it('caps category weights so one category cannot run away', () => {
    let p = createProfile(['food']);
    for (let i = 0; i < 20; i++) p = applySwipe(p, make(`f${i}`, ['food']), 'superlike');
    expect(p.categoryWeights.food).toBe(6);
  });

  it('every swipe, like or dislike, shifts the next card', () => {
    const museum = byId.get('test:museum')!;
    const beach = byId.get('test:beach')!;
    const base = createProfile();
    const liked = applySwipe(base, museum, 'like');
    expect(rankDeck(cards, liked, ctx, { swipedCount: 1, varietyEvery: 0 })[0].attraction.id).toBe(museum.id);
    const disliked = applySwipe(base, beach, 'dislike');
    const order = rankDeck(cards, disliked, ctx, { swipedCount: 1, varietyEvery: 0, streakPenalty: 0 }).map((r) => r.attraction.id);
    expect(order[order.length - 1]).toBe(beach.id);
  });

  it('inserts a variety card in every 5th slot', () => {
    const p = createProfile(['food']);
    const ranked = rankDeck(cards, p, ctx, { swipedCount: 0 }, byId);
    expect(ranked[4].variety).toBe(true);
    expect(ranked[4].attraction.categories[0]).not.toBe('food');
    expect(ranked.slice(0, 4).every((r) => !r.variety)).toBe(true);
  });

  it('about 20% of a long deck is variety', () => {
    const many = Array.from({ length: 50 }, (_, i) =>
      make(`c${i}`, [(['food', 'art', 'museums', 'nature', 'beaches'] as Category[])[i % 5]]),
    );
    const p = createProfile(['food']);
    const ranked = rankDeck(many, p, ctx, { swipedCount: 0 });
    const share = ranked.filter((r) => r.variety).length / ranked.length;
    expect(share).toBeGreaterThan(0.1);
    expect(share).toBeLessThanOrEqual(0.2);
  });

  it('re-ranks after swipes', () => {
    let p = createProfile();
    p = applySwipe(p, make('m1', ['museums']), 'superlike');
    const ranked = rankDeck(cards, p, ctx, { swipedCount: 1, varietyEvery: 0 });
    expect(ranked[0].attraction.categories[0]).toBe('museums');
  });

  it('is deterministic', () => {
    const p = createProfile(['art']);
    const a = rankDeck(cards, p, ctx, { swipedCount: 3 }, byId).map((r) => r.attraction.id);
    const b = rankDeck(cards, p, ctx, { swipedCount: 3 }, byId).map((r) => r.attraction.id);
    expect(a).toEqual(b);
  });
});

describe('trip eligibility on real seed data', () => {
  const lisbon = SEED_FILES.lisbon.attractions.attractions;
  const base: TripSettings = {
    destinationId: 'lisbon',
    startPoint: { lat: 38.7138, lng: -9.1394 },
    startPointName: 'Rossio',
    date: '2026-12-07', // Monday: many Lisbon museums are closed
    startTime: '10:00',
    endTime: '16:00',
    groupSize: 2,
    walking: 'moderate',
    budget: 'medium',
    transport: 'walk',
    interests: [],
    avoidFlaggedAreas: true,
  };

  it('drops places closed on the trip day', () => {
    const ids = lisbon.filter((a) => eligibleForTrip(a, base)).map((a) => a.id);
    expect(ids).not.toContain('lisbon:museu-azulejo'); // closed Mondays
    expect(ids).toContain('lisbon:castelo-sao-jorge');
  });

  it('drops places too far to walk to in a short window', () => {
    const short = { ...base, date: '2026-12-08', startTime: '10:00', endTime: '12:00' };
    const ids = lisbon.filter((a) => eligibleForTrip(a, short)).map((a) => a.id);
    expect(ids).not.toContain('lisbon:oceanario');
    const transit = lisbon.filter((a) => eligibleForTrip(a, { ...short, transport: 'walk+transit' }));
    expect(transit.map((a) => a.id)).toContain('lisbon:oceanario');
  });

  it('respects the "avoid flagged areas" setting (fixture statuses)', () => {
    const tue = { ...base, date: '2026-12-08', startTime: '10:00', endTime: '22:00' };
    const castle = lisbon.find((a) => a.id === 'lisbon:castelo-sao-jorge')!; // open until 18:00 in winter notes, 21:00 in data
    const avoid = () => 'avoid' as const;
    const afterDark = () => 'avoid-after-dark' as const;
    expect(eligibleForTrip(castle, tue, avoid)).toBe(false);
    expect(eligibleForTrip(castle, { ...tue, avoidFlaggedAreas: false }, avoid)).toBe(true);
    // After-dark areas are fine while there's daylight in the window...
    expect(eligibleForTrip(castle, tue, afterDark)).toBe(true);
    // ...but not for an evening-only window.
    expect(eligibleForTrip(castle, { ...tue, startTime: '19:30', endTime: '22:00' }, afterDark)).toBe(false);
  });

  it('leaves a decent deck for a typical afternoon', () => {
    const tue = { ...base, date: '2026-12-08' };
    expect(lisbon.filter((a) => eligibleForTrip(a, tue)).length).toBeGreaterThanOrEqual(20);
  });
});
