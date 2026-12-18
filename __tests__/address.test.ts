import { addressSearchUrl, customPoint, CUSTOM_START_ID, parseAddresses, viewboxFor } from '../src/core/address';
import { searchAddresses } from '../src/services/address';

const bbox: [number, number, number, number] = [-8.69, 41.13, -8.55, 41.19]; // Porto-ish [minLng, minLat, maxLng, maxLat]

describe('address search', () => {
  it('keeps the search inside a slightly padded city box', () => {
    expect(viewboxFor(bbox)).toBe('-8.71100,41.19900,-8.52900,41.12100');
    const u = new URL(addressSearchUrl('https://nominatim.example', ' Rua de Santa Catarina 10 ', bbox));
    expect(u.searchParams.get('q')).toBe('Rua de Santa Catarina 10');
    expect(u.searchParams.get('bounded')).toBe('1');
    expect(u.searchParams.get('viewbox')).toBe(viewboxFor(bbox));
  });

  it('reads results, skips bad or far rows and duplicates, and shortens names', () => {
    const rows = [
      { lat: '41.1496', lon: '-8.6048', display_name: '10, Rua de Santa Catarina, Santo Ildefonso, Porto, 4000-441, Portugal' },
      { lat: '41.1496', lon: '-8.6048', display_name: '10, Rua de Santa Catarina, Santo Ildefonso, Porto, 4000-441, Portugal' },
      { lat: '38.7', lon: '-9.1', display_name: 'Lisbon far away' },
      { lat: 'x', lon: '-8.6', display_name: 'bad' },
      { lat: '41.15', lon: '-8.6' },
    ];
    const r = parseAddresses(rows, bbox);
    expect(r).toHaveLength(1);
    expect(r[0].name).toBe('10, Rua de Santa Catarina, Santo Ildefonso');
    expect(r[0].location).toEqual({ lat: 41.1496, lng: -8.6048 });
    expect(parseAddresses({}, bbox)).toEqual([]);
    expect(parseAddresses(null, bbox)).toEqual([]);
  });

  it('turns a pick into a start point', () => {
    expect(customPoint(CUSTOM_START_ID, { name: 'My hotel', location: { lat: 1, lng: 2 } })).toEqual({
      id: 'custom-start', name: 'My hotel', kind: 'landmark', location: { lat: 1, lng: 2 },
    });
  });
});

describe('searchAddresses', () => {
  const ok = (body: unknown) => ({ ok: true, status: 200, text: async () => JSON.stringify(body) });
  it('does not call the server for very short input', async () => {
    global.fetch = jest.fn() as never;
    expect(await searchAddresses('ab', bbox)).toEqual([]);
    expect(global.fetch).not.toHaveBeenCalled();
  });
  it('returns results, an empty list for no match, and a readable error when the server is busy', async () => {
    global.fetch = jest.fn(async () => ok([{ lat: '41.15', lon: '-8.6', display_name: 'A, B, C, D' }])) as never;
    expect(await searchAddresses('Rua A', bbox)).toHaveLength(1);
    global.fetch = jest.fn(async () => ok([])) as never;
    expect(await searchAddresses('Rua zzz', bbox)).toEqual([]);
    global.fetch = jest.fn(async () => ({ ok: false, status: 503, text: async () => '' })) as never;
    await expect(searchAddresses('Rua A', bbox)).rejects.toThrow(/busy or down \(HTTP 503\)/);
  });
});
