import {
  billingMonth, canSpend, capFor, currentUsage, DEFAULT_GOOGLE_SETTINGS, emptyUsage, meter, parseSearch, photoMediaUrl, recordCall, redactKey, searchBody, worstState,
} from '../src/core/googlePlaces';

const attraction = { name: 'Livraria Lello', location: { lat: 41.1469, lng: -8.6149 } };

describe('billing month and usage', () => {
  it('uses the Pacific-time month', () => {
    expect(billingMonth(new Date('2026-12-16T03:00:00Z'))).toBe('2026-12');
    expect(billingMonth(new Date('2026-12-01T05:00:00Z'))).toBe('2026-11'); // still Nov 30 evening in Los Angeles
  });
  it('starts from zero in a new month', () => {
    const old = { month: '2026-11', counts: { 'place-photos': 900 } as const };
    expect(currentUsage(old, new Date('2026-12-16T12:00:00Z')).counts).toEqual({});
    expect(currentUsage({ month: '2026-12', counts: { 'place-photos': 5 } }, new Date('2026-12-16T12:00:00Z')).counts['place-photos']).toBe(5);
  });
});

describe('caps and the meter', () => {
  it('defaults the stop limit to a bit under the free amount', () => {
    expect(capFor('place-photos', DEFAULT_GOOGLE_SETTINGS)).toBe(850);
    expect(capFor('text-search-pro', DEFAULT_GOOGLE_SETTINGS)).toBe(4250);
    expect(capFor('place-photos', { preferGoogle: false, caps: { 'place-photos': 100 } })).toBe(100);
    expect(capFor('place-photos', { preferGoogle: false, caps: { 'place-photos': -5 } })).toBe(850);
  });
  it('stops spending at the cap and never goes past it', () => {
    let u = emptyUsage();
    const s = { preferGoogle: false, caps: { 'place-photos': 3 } };
    for (let i = 0; i < 10; i++) if (canSpend(u, 'place-photos', s)) u = recordCall(u, 'place-photos');
    expect(u.counts['place-photos']).toBe(3);
    expect(canSpend(u, 'place-photos', s)).toBe(false);
    expect(canSpend(u, 'text-search-pro', s)).toBe(true);
  });
  it('warns at 80% of the free amount and says stopped at the cap', () => {
    const rows = (n: number) => meter({ month: 'm', counts: { 'place-photos': n } }, DEFAULT_GOOGLE_SETTINGS).find((r) => r.sku === 'place-photos')!;
    expect(rows(100).state).toBe('ok');
    expect(rows(800).state).toBe('warn');
    expect(rows(849).state).toBe('warn');
    expect(rows(850).state).toBe('stopped');
    expect(rows(100).share).toBeCloseTo(0.1);
    expect(rows(1100).overUsd).toBeCloseTo(0.7); // only reachable if the user raised the cap
    expect(rows(500).overUsd).toBe(0);
    expect(worstState(meter({ month: 'm', counts: { 'place-photos': 900 } }, DEFAULT_GOOGLE_SETTINGS))).toBe('stopped');
    expect(worstState(meter(emptyUsage(), DEFAULT_GOOGLE_SETTINGS))).toBe('ok');
  });
});

describe('search and photos', () => {
  it('asks for a place near the attraction', () => {
    const b = searchBody(attraction, 'Porto');
    expect(b.textQuery).toBe('Livraria Lello, Porto');
    expect(b.locationBias.circle.radius).toBe(250);
  });
  const result = (o: object) => ({
    places: [{ displayName: { text: 'Livraria Lello' }, location: { latitude: 41.1469, longitude: -8.6148 }, googleMapsUri: 'https://maps.google.com/?cid=1',
      photos: [{ name: 'places/X/photos/Y', authorAttributions: [{ displayName: 'Ana', uri: 'https://maps.google.com/u/1' }] }], ...o }],
  });
  it('takes a matching result with its author', () => {
    expect(parseSearch(result({}), attraction)).toEqual({
      photoName: 'places/X/photos/Y', placeName: 'Livraria Lello', googleMapsUri: 'https://maps.google.com/?cid=1', authorName: 'Ana', authorUri: 'https://maps.google.com/u/1',
    });
  });
  it('rejects a different place, a far place, or a result with no photo', () => {
    expect(parseSearch(result({ displayName: { text: 'Starbucks' } }), attraction)).toBeUndefined();
    expect(parseSearch(result({ location: { latitude: 41.2, longitude: -8.6 } }), attraction)).toBeUndefined();
    expect(parseSearch(result({ photos: [] }), attraction)).toBeUndefined();
    expect(parseSearch({}, attraction)).toBeUndefined();
  });
  it('falls back to a generic author credit', () => {
    expect(parseSearch(result({ photos: [{ name: 'p' }] }), attraction)!.authorName).toBe('a Google Maps contributor');
  });
  it('builds the photo URL without any key and hides keys in messages', () => {
    expect(photoMediaUrl('places/X/photos/Y')).toBe('https://places.googleapis.com/v1/places/X/photos/Y/media?maxWidthPx=640&skipHttpRedirect=true');
    expect(redactKey('failed https://x?key=SECRET123', 'SECRET123')).toBe('failed https://x?key=[key hidden]');
    expect(redactKey('nothing', '')).toBe('nothing');
  });
});
