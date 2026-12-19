/**
 * Speed guards. The day planner runs after every swipe and every plan edit, so
 * it has to stay fast on a full-size city; Overpass requests are hedged so one
 * slow free server doesn't hold up a city load.
 */
import { pointInArea } from '../src/core/geo';
import { buildItinerary } from '../src/core/scheduler';
import { applySwipe, createProfile } from '../src/core/scoring';
import type { AreaGeometry, TripSettings } from '../src/core/types';
import { PREBUILT } from '../src/data/prebuilt';
import { OVERPASS_HEDGE, OVERPASS_RETRY, resetOverpassPreference, runOverpass } from '../src/data/sources/live/overpass';

describe('day planner speed', () => {
  it('plans a busy day in a big prebuilt city well under a second', () => {
    const b = PREBUILT.find((p) => p.city.name === 'Rome')!.load();
    const settings: TripSettings = {
      destinationId: b.destination.id, startPoint: b.destination.center!, startPointName: 'Center', date: '2026-12-08',
      startTime: '09:00', endTime: '20:00', groupSize: 2, walking: 'moderate', budget: 'medium', transport: 'walk', interests: [], avoidFlaggedAreas: true,
    };
    let profile = createProfile();
    b.attractions.slice(0, 30).forEach((a, i) => (profile = applySwipe(profile, a, i % 3 ? 'like' : 'dislike', `t${i}`)));
    const input = { settings, attractions: b.attractions, neighborhoods: b.neighborhoods.features, profile, sunsetMinutes: 1100 };
    buildItinerary(input); // warm up
    const t = performance.now();
    const plan = buildItinerary(input);
    expect(performance.now() - t).toBeLessThan(1000); // was ~15 s before the geometry and 2-opt fixes
    expect(plan.stops.length).toBeGreaterThan(3);
  });
});

describe('pointInArea', () => {
  const sq: AreaGeometry = { type: 'Polygon', coordinates: [[[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]], [[0.5, 0.5], [1, 0.5], [1, 1], [0.5, 1], [0.5, 0.5]]] };
  it('is unchanged by the bounding-box shortcut', () => {
    expect(pointInArea({ lat: 1.5, lng: 1.5 }, sq)).toBe(true);
    expect(pointInArea({ lat: 0.7, lng: 0.7 }, sq)).toBe(false); // in the hole
    expect(pointInArea({ lat: 3, lng: 1 }, sq)).toBe(false);
    expect(pointInArea({ lat: 1, lng: -0.1 }, sq)).toBe(false);
  });
});

describe('hedged Overpass requests', () => {
  const realHedge = OVERPASS_HEDGE.afterMs;
  beforeEach(() => {
    OVERPASS_RETRY.waitsMs = [1, 1];
    OVERPASS_HEDGE.afterMs = 20;
    resetOverpassPreference();
  });
  afterAll(() => {
    OVERPASS_HEDGE.afterMs = realHedge;
  });

  it('asks the next server when the first is slow, takes the first answer and cancels the rest', async () => {
    const asked: string[] = [];
    let slowAborted = false;
    global.fetch = jest.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const host = new URL(String(input)).host;
      asked.push(host);
      if (host === 'overpass.private.coffee') {
        return new Promise<Response>((_, reject) =>
          init?.signal?.addEventListener('abort', () => {
            slowAborted = true;
            reject(new Error('aborted'));
          }),
        );
      }
      return Promise.resolve({ ok: true, status: 200, text: async () => JSON.stringify({ elements: [{ type: 'node', id: 1 }] }) } as Response);
    }) as jest.Mock;
    const t = Date.now();
    const els = await runOverpass('[out:json];node(1);out;');
    expect(els).toEqual([{ type: 'node', id: 1 }]);
    expect(asked).toEqual(['overpass.private.coffee', 'maps.vk.com']);
    expect(slowAborted).toBe(true);
    expect(Date.now() - t).toBeLessThan(2000);
  });

  it('still reports every error when all servers fail', async () => {
    global.fetch = jest.fn(async () => ({ ok: false, status: 504, text: async () => '' }) as Response) as jest.Mock;
    await expect(runOverpass('x')).rejects.toThrow(/HTTP 504/);
  });
});
