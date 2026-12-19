import { isClosedForGood, osmCheckDate, placeCheck, safeWebsite } from '../src/core/placeCheck';
import type { Attraction } from '../src/core/types';
import { parseAttractions, type OsmElement } from '../src/data/sources/live/overpass';

const TODAY = '2026-12-19';
const el = (id: number, tags: Record<string, string>): OsmElement => ({ type: 'node', id, lat: 41.15 + id / 1000, lon: -8.61, tags });

describe('places marked closed for good are left out', () => {
  it.each([
    [{ disused: 'yes' }],
    [{ opening_hours: 'closed' }],
    [{ end_date: '2023' }],
    [{ end_date: '2026-11-30' }],
    [{ name: 'Café Luz (closed)' }],
    [{ name: 'Tasca Velha (Fechado)' }],
  ])('%j', (extra) => {
    expect(isClosedForGood({ amenity: 'cafe', name: 'X', ...extra }, TODAY)).toBe(true);
  });

  it('keeps open places and future end dates', () => {
    expect(isClosedForGood({ amenity: 'cafe', name: 'Closed Loop Coffee' }, TODAY)).toBe(false);
    expect(isClosedForGood({ amenity: 'cafe', name: 'X', end_date: '2027-03' }, TODAY)).toBe(false);
    expect(isClosedForGood({ amenity: 'cafe', name: 'X', opening_hours: 'Mo-Fr 08:00-18:00' }, TODAY)).toBe(false);
  });

  it('parseAttractions drops them and keeps the check date of the rest', () => {
    const { items } = parseAttractions(
      [
        el(1, { tourism: 'museum', name: 'Open Museum', opening_hours: 'Tu-Su 10:00-18:00', check_date: '2025-05-02' }),
        el(2, { tourism: 'museum', name: 'Shut Museum', disused: 'yes' }),
        el(3, { amenity: 'restaurant', name: 'Old Place (closed)' }),
      ],
      'x',
      'X',
      undefined,
      TODAY,
    );
    expect(items.map((a) => a.name)).toEqual(['Open Museum']);
    expect(items[0].checkedOn).toBe('2025-05-02');
  });
});

describe('osmCheckDate', () => {
  it('prefers the hours-specific date and ignores junk', () => {
    expect(osmCheckDate({ check_date: '2021-01-01', 'check_date:opening_hours': '2025-03' })).toBe('2025-03');
    expect(osmCheckDate({ check_date: 'last spring' })).toBeUndefined();
  });
});

const base = (over: Partial<Attraction>): Attraction => ({
  id: 'x:1',
  destinationId: 'x',
  name: 'Place',
  categories: ['museums'],
  tags: [],
  description: '',
  location: { lat: 0, lng: 0 },
  visitMinutes: { typical: 60, min: 30, max: 90 },
  cost: 1,
  indoor: true,
  hours: { weekly: { mon: [{ open: '10:00', close: '18:00' }] } },
  source: { kind: 'osm-overpass', verified: false },
  ...over,
});

describe('placeCheck: says how sure the hours are, never more', () => {
  it('recent OSM check: no nudge', () => {
    const c = placeCheck(base({ checkedOn: '2025-05-02', website: 'museu.pt' }), TODAY)!;
    expect(c.text).toBe('Hours from OpenStreetMap, checked May 2025');
    expect(c.confirm).toBe(false);
    expect(c.website).toBe('https://museu.pt');
  });
  it('old OSM check: may have changed', () => {
    const c = placeCheck(base({ checkedOn: '2019' }), TODAY)!;
    expect(c.text).toMatch(/checked 2019\. May have changed/);
    expect(c.confirm).toBe(true);
  });
  it('no check date or no hours: asks the user to confirm', () => {
    expect(placeCheck(base({}), TODAY)!.confirm).toBe(true);
    expect(placeCheck(base({ hours: { unknown: true } }), TODAY)!.text).toBe('Hours not listed. Check before you go');
  });
  it('unverified seed hours say so', () => {
    const c = placeCheck(base({ source: { kind: 'seed', verified: false } }), TODAY)!;
    expect(c.confirm).toBe(true);
  });
  it('open public spaces need no line unless there is a website', () => {
    expect(placeCheck(base({ hours: { alwaysOpen: true } }), TODAY)).toBeUndefined();
  });
  it('only opens web links', () => {
    expect(safeWebsite('javascript:alert(1)')).toBeUndefined();
    expect(safeWebsite('http://a.pt;https://b.pt')).toBe('http://a.pt');
  });
});
