import { directionsUrl, googleMapsLinks, MAX_WAYPOINTS } from '../src/core/googleMaps';
import type { Attraction, Itinerary, ItineraryStop, RouteLeg } from '../src/core/types';

const leg = (mode: RouteLeg['mode'] = 'walk'): RouteLeg => ({ fromId: 'a', toId: 'b', mode, distanceMeters: 1, durationMinutes: 1, provider: 'estimate' });
const att = (i: number): Attraction => ({
  id: `t:${i}`, destinationId: 't', name: `P${i}`, categories: ['art'], tags: [], description: 'x',
  location: { lat: 1 + i / 1000, lng: 2 }, visitMinutes: { typical: 10, min: 5, max: 20 }, cost: 0, indoor: false,
  hours: { alwaysOpen: true }, source: { kind: 'seed', verified: false },
});
const stop = (i: number, mode?: RouteLeg['mode']): ItineraryStop => ({
  attractionId: `t:${i}`, arrive: '10:00', start: '10:00', depart: '10:10', waitMinutes: 0, visitMinutes: 10,
  legIn: leg(mode), mustDo: false, isMealStop: false, suggested: false,
});
function planOf(n: number, extra: Partial<Itinerary> = {}): { plan: Itinerary; byId: Map<string, Attraction> } {
  const atts = Array.from({ length: n }, (_, i) => att(i + 1));
  return {
    byId: new Map(atts.map((a) => [a.id, a])),
    plan: {
      id: 'x', createdAt: '', endsAt: '12:00', slackMinutes: 0, didNotFit: [], warnings: [], sunsetMinutes: 1100,
      stops: atts.map((_, i) => stop(i + 1)),
      settings: {
        destinationId: 't', startPoint: { lat: 1, lng: 2 }, startPointName: 'S', date: '2026-12-08', startTime: '10:00',
        endTime: '14:00', groupSize: 1, walking: 'moderate', budget: 'medium', transport: 'walk', interests: [], avoidFlaggedAreas: true,
      },
      ...extra,
    },
  };
}

describe('Google Maps links', () => {
  it('builds a keyless walking directions URL with waypoints in order', () => {
    const url = directionsUrl([{ lat: 1, lng: 2 }, { lat: 3, lng: 4 }, { lat: 5, lng: 6 }]);
    const u = new URL(url);
    expect(u.origin + u.pathname).toBe('https://www.google.com/maps/dir/');
    expect(u.searchParams.get('api')).toBe('1');
    expect(u.searchParams.get('origin')).toBe('1.000000,2.000000');
    expect(u.searchParams.get('waypoints')).toBe('3.000000,4.000000');
    expect(u.searchParams.get('destination')).toBe('5.000000,6.000000');
    expect(u.searchParams.get('travelmode')).toBe('walking');
  });

  it('uses one link for a short day', () => {
    const { plan, byId } = planOf(5);
    const links = googleMapsLinks(plan, byId);
    expect(links).toHaveLength(1);
    expect(links[0].label).toBe('Whole route');
    expect(new URL(links[0].url).searchParams.get('waypoints')!.split('|')).toHaveLength(4);
  });

  it('splits long days into chained links of at most 9 waypoints', () => {
    const { plan, byId } = planOf(14);
    const links = googleMapsLinks(plan, byId);
    expect(links.length).toBe(2);
    for (const l of links) {
      const wp = new URL(l.url).searchParams.get('waypoints');
      expect((wp ? wp.split('|') : []).length).toBeLessThanOrEqual(MAX_WAYPOINTS);
    }
    // The second link starts where the first ends.
    expect(new URL(links[1].url).searchParams.get('origin')).toBe(new URL(links[0].url).searchParams.get('destination'));
    expect(links[0].label).toBe('Stops 1–10');
    expect(links[1].label).toBe('Stops 10–14');
  });

  it('ends at the deadline return point and switches to transit if any hop needs it', () => {
    const { plan, byId } = planOf(2);
    plan.settings.deadline = { kind: 'ship', returnPoint: { lat: 9, lng: 9 }, returnPointName: 'Pier', at: '15:00', bufferMinutes: 60 };
    plan.returnLeg = leg('transit');
    const u = new URL(googleMapsLinks(plan, byId)[0].url);
    expect(u.searchParams.get('destination')).toBe('9.000000,9.000000');
    expect(u.searchParams.get('travelmode')).toBe('transit');
  });

  it('returns nothing for an empty plan', () => {
    const { plan, byId } = planOf(0);
    expect(googleMapsLinks(plan, byId)).toEqual([]);
  });
});
