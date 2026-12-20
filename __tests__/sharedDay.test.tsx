import { render, screen } from '@testing-library/react-native';

import Shared from '../app/shared';
import { buildItinerary } from '../src/core/scheduler';
import { applySwipe, createProfile } from '../src/core/scoring';
import {
  decodePath,
  decodeSharedDay,
  encodePath,
  encodeSharedDay,
  fromBase64Url,
  sharedDayFromPlan,
  sharedDayUrl,
  sharedMapData,
  sharedPayloadFrom,
  simplify,
  toBase64Url,
  utf8Decode,
  utf8Encode,
  type SharedDay,
} from '../src/core/sharedDay';
import { emptyExtras } from '../src/core/tripExtras';
import type { Attraction, Itinerary, TransitRide } from '../src/core/types';
import { SEED_FILES } from '../src/data/seed';
import { isLocalAddress } from '../src/services/shareTrip';

let mockLinkParam: string | undefined;
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => (mockLinkParam ? { d: mockLinkParam } : {}),
}));
jest.mock('react-native-webview', () => ({ WebView: () => null }));

/** A real Lisbon day from the seed data, planned by the real scheduler. */
function lisbonDay() {
  const attractions = SEED_FILES.lisbon.attractions.attractions as Attraction[];
  const liked = attractions.slice(0, 8);
  const profile = liked.reduce((p, a, i) => applySwipe(p, a, 'like', `s${i}`), createProfile());
  const plan = buildItinerary({
    settings: {
      destinationId: 'lisbon',
      startPoint: { lat: 38.711, lng: -9.139 },
      startPointName: 'Hotel Avenida',
      date: '2027-03-02',
      startTime: '09:00',
      endTime: '18:00',
      groupSize: 2,
      walking: 'moderate',
      budget: 'medium',
      transport: 'walk+transit',
      interests: [],
      avoidFlaggedAreas: true,
    },
    attractions,
    neighborhoods: SEED_FILES.lisbon.neighborhoods.features,
    profile,
    now: new Date('2027-03-01T09:00:00Z'),
  });
  return { plan, byId: new Map(attractions.map((a) => [a.id, a])) };
}

describe('packing a day into a link', () => {
  it('round-trips text, including accents, emoji and quotes', () => {
    const s = 'Café “Ñandú” 🚋 São Jorge <b>&';
    expect(utf8Decode(utf8Encode(s))).toBe(s);
    expect(utf8Decode(fromBase64Url(toBase64Url(utf8Encode(s))))).toBe(s);
    expect(toBase64Url(utf8Encode(s))).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it('encodes paths as Google polylines and simplifies straight runs', () => {
    expect(encodePath([{ lat: 38.5, lng: -120.2 }, { lat: 40.7, lng: -120.95 }, { lat: 43.252, lng: -126.453 }])).toBe('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
    const line = Array.from({ length: 50 }, (_, i) => ({ lat: 38.7 + i * 0.0001, lng: -9.1 }));
    expect(simplify(line)).toHaveLength(2);
    const back = decodePath(encodePath(line));
    expect(back[49].lat).toBeCloseTo(38.7049, 5);
  });

  it('keeps a real planned day intact, and fits in a normal link', () => {
    const { plan, byId } = lisbonDay();
    expect(plan.stops.length).toBeGreaterThan(2);
    const extras = emptyExtras();
    const first = plan.stops[0].attractionId;
    extras.notes[first] = { text: 'Bring cash for the tram', links: [], checklist: [{ id: 'c', text: 'Secret', done: false }] };
    extras.reservations.push({ id: 'r', title: 'Lunch at Ramiro', time: '13:00', durationMinutes: 60, confirmation: 'CONF-123' });
    extras.expenses.push({ id: 'e', title: 'Taxi', amountCents: 1500, category: 'transport', paidBy: 'me', splitAmong: [] });

    const day = sharedDayFromPlan(plan, byId, 'Lisbon', extras);
    const url = sharedDayUrl('https://wayside.example/', day);
    expect(url.startsWith('https://wayside.example/shared#d=')).toBe(true);
    // Messaging apps handle links of several thousand characters; a full day stays well under that.
    expect(url.length).toBeLessThan(4000);

    const back = decodeSharedDay(sharedPayloadFrom(url)!)!;
    expect(back.city).toBe('Lisbon');
    expect(back.stops.map((s) => s.name)).toEqual(plan.stops.map((s) => byId.get(s.attractionId)!.name));
    expect(back.stops.map((s) => s.arrive)).toEqual(plan.stops.map((s) => s.arrive));
    expect(back.stops[0].note).toBe('Bring cash for the tram');
    expect(back.reservations).toEqual([{ time: '13:00', title: 'Lunch at Ramiro', minutes: 60 }]);
    // Private bits never go in the link.
    const raw = utf8Decode(fromBase64Url(sharedPayloadFrom(url)!));
    expect(raw).not.toContain('CONF-123');
    expect(raw).not.toContain('Secret');
    expect(raw).not.toContain('1500');
  });

  it('carries a transit ride as steps and a drawn line', () => {
    const ride: TransitRide = {
      vehicle: 'tram',
      line: 'Tram 28',
      towards: 'Prazeres',
      board: { lat: 38.71, lng: -9.14 },
      boardName: 'Martim Moniz',
      alight: { lat: 38.713, lng: -9.133 },
      alightName: 'Graça',
      stopCount: 5,
      waitMinutes: 6,
      rideMinutes: 12,
      linePath: [{ lat: 38.711, lng: -9.138 }, { lat: 38.712, lng: -9.135 }],
      osmRelation: 1,
      walkToMinutes: 3,
      walkFromMinutes: 2,
      totalMinutes: 23,
      rideMeters: 1500,
      walkMeters: 300,
      path: [{ lat: 38.709, lng: -9.141 }, { lat: 38.71, lng: -9.14 }, { lat: 38.713, lng: -9.133 }, { lat: 38.714, lng: -9.132 }],
    };
    const plan = {
      settings: { date: '2027-03-02', startTime: '09:00', startPointName: 'Start', startPoint: { lat: 38.709, lng: -9.141 }, roundTrip: false },
      endsAt: '10:00',
      stops: [
        {
          attractionId: 'a',
          arrive: '09:23',
          start: '09:23',
          depart: '10:00',
          waitMinutes: 0,
          visitMinutes: 37,
          legIn: { fromId: 's', toId: 'a', mode: 'transit', distanceMeters: 1800, durationMinutes: 23, provider: 'osm-transit', ride },
        },
      ],
    } as unknown as Itinerary;
    const byId = new Map([['a', { id: 'a', name: 'Miradouro da Graça', categories: ['photo-spots'], location: { lat: 38.714, lng: -9.132 } }]]) as unknown as Map<string, Attraction>;
    const back = decodeSharedDay(encodeSharedDay(sharedDayFromPlan(plan, byId, 'Lisbon')))!;
    const leg = back.stops[0].legIn;
    expect(leg.kind).toBe('ride');
    if (leg.kind !== 'ride') return;
    expect(leg.title).toBe('Tram 28 towards Prazeres');
    expect(leg.steps[0]).toBe('Walk 3 min to Martim Moniz');
    expect(leg.steps[1]).toContain('for 5 stops');
    const map = sharedMapData(back);
    expect(map.legs.map((l) => l.mode)).toEqual(['walk', 'transit', 'walk']);
    expect(map.points.map((p) => p.label)).toEqual(['S', '1']);
  });

  it('turns away broken, cut-off or hostile links instead of crashing', () => {
    const { plan, byId } = lisbonDay();
    const good = encodeSharedDay(sharedDayFromPlan(plan, byId, 'Lisbon'));
    expect(decodeSharedDay(good.slice(0, good.length / 2))).toBeUndefined();
    expect(decodeSharedDay('not*base64')).toBeUndefined();
    expect(decodeSharedDay('')).toBeUndefined();
    expect(decodeSharedDay(toBase64Url(utf8Encode('[2,"x"]')))).toBeUndefined();
    const evil = JSON.parse(utf8Decode(fromBase64Url(good)));
    evil[6][0][9] = 'javascript:alert(1)';
    evil[6][0][4] = '9am';
    expect(decodeSharedDay(toBase64Url(utf8Encode(JSON.stringify(evil))))).toBeUndefined();
    evil[6][0][4] = '09:00';
    const back = decodeSharedDay(toBase64Url(utf8Encode(JSON.stringify(evil))))!;
    expect(back.stops[0].photo).toBeUndefined();
  });

  it('finds the day in a fragment or a query, and spots local-only addresses', () => {
    expect(sharedPayloadFrom('#d=abc_-1')).toBe('abc_-1');
    expect(sharedPayloadFrom('?x=1&d=zz')).toBe('zz');
    expect(sharedPayloadFrom('#nothing')).toBeUndefined();
    expect(isLocalAddress('http://localhost:8081/shared#d=1')).toBe(true);
    expect(isLocalAddress('http://192.168.1.4:8081/shared')).toBe(true);
    expect(isLocalAddress('https://wayside.example/shared')).toBe(false);
  });
});

describe('the shared day screen', () => {
  const day: SharedDay = {
    city: 'Lisbon',
    date: '2027-03-02',
    startTime: '09:00',
    endsAt: '13:00',
    start: { name: 'Hotel Avenida', at: { lat: 38.711, lng: -9.139 } },
    stops: [
      { name: 'Castelo de São Jorge', category: 'history', at: { lat: 38.7139, lng: -9.1334 }, arrive: '09:20', depart: '11:00', stay: 90, note: 'Tickets at the gate', legIn: { kind: 'walk', minutes: 20, meters: 1400, street: true } },
    ],
    end: { name: 'Hotel Avenida', at: { lat: 38.711, lng: -9.139 }, leg: { kind: 'taxi', minutes: 12, meters: 2100, road: true }, isStart: true },
    reservations: [{ time: '11:30', title: 'Lunch at Ramiro', minutes: 60 }],
  };

  it('shows the day read-only with a way to plan your own', async () => {
    mockLinkParam = encodeSharedDay(day);
    await render(<Shared />);
    expect(screen.getByText('A morning in Lisbon')).toBeTruthy();
    expect(screen.getByText(/Shared with you/)).toBeTruthy();
    expect(screen.getByText('1. Castelo de São Jorge')).toBeTruthy();
    expect(screen.getByText('“Tickets at the gate”')).toBeTruthy();
    expect(screen.getByText('Lunch at Ramiro')).toBeTruthy();
    expect(screen.getByText(/Walk 20 min · 1.4 km · via streets/)).toBeTruthy();
    expect(screen.getByText('Back at Hotel Avenida')).toBeTruthy();
    expect(screen.getByText('Plan your own day in Lisbon')).toBeTruthy();
    // No editing on someone else's day.
    expect(screen.queryByText(/Remove|Swap|Notes/)).toBeNull();
  });

  it('explains a broken link', async () => {
    mockLinkParam = 'garbage';
    await render(<Shared />);
    expect(screen.getByText(/doesn't open a day/)).toBeTruthy();
    expect(screen.getByText('Plan my own day')).toBeTruthy();
  });
});
