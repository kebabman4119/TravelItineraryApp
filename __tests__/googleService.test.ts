import { getGoogleState, googlePhoto, googleSummary, resetGoogleForTests, setGoogleKey, setGoogleSettings, checkGoogleKey } from '../src/services/googlePlaces';

const place = { id: 'p1', name: 'Livraria Lello', location: { lat: 41.1469, lng: -8.6149 } };
const searchOk = { places: [{ id: 'ChIJ1', displayName: { text: 'Livraria Lello' }, location: { latitude: 41.1469, longitude: -8.6149 }, googleMapsUri: 'https://maps.google.com/?cid=1', photos: [{ name: 'places/X/photos/Y', authorAttributions: [{ displayName: 'Ana' }] }] }] };
const resp = (status: number, body: unknown) => ({ ok: status < 400, status, text: async () => JSON.stringify(body) });

let calls: { url: string; init: RequestInit }[] = [];
function fakeGoogle(opts: { search?: number } = {}) {
  calls = [];
  global.fetch = jest.fn(async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), init });
    if (String(url).includes('searchText')) {
      // Each search names its own photo, as different places would.
      const n = calls.filter((c) => c.url.includes('searchText')).length;
      const body = { places: [{ ...searchOk.places[0], photos: [{ ...searchOk.places[0].photos[0], name: `places/X/photos/Y${n}` }] }] };
      return resp(opts.search ?? 200, opts.search && opts.search !== 200 ? { error: { message: 'API not enabled' } } : body);
    }
    if (String(url).endsWith('/places/ChIJ1')) return resp(200, { editorialSummary: { text: 'Neo-Gothic bookshop with a famous red staircase.' } });
    return resp(200, { photoUri: 'https://lh3.googleusercontent.com/abc' });
  }) as never;
}

beforeEach(async () => {
  await require('@react-native-async-storage/async-storage').clear();
  resetGoogleForTests();
});

it('does nothing and spends nothing without a key', async () => {
  fakeGoogle();
  expect(await googlePhoto(place, 'Porto')).toBeNull();
  expect(calls).toHaveLength(0);
});

it('finds a photo, counts each product, sends the key only as a header, and remembers it for the session', async () => {
  fakeGoogle();
  await setGoogleKey('SECRET-KEY');
  const shot = await googlePhoto(place, 'Porto');
  expect(shot).toMatchObject({ uri: 'https://lh3.googleusercontent.com/abc', authorName: 'Ana', credit: 'Google Maps' });
  expect(getGoogleState().usage.counts).toEqual({ 'text-search-pro': 1, 'place-photos': 1 });
  expect(calls.every((c) => !c.url.includes('SECRET-KEY'))).toBe(true);
  expect((calls[0].init.headers as Record<string, string>)['X-Goog-Api-Key']).toBe('SECRET-KEY');
  await googlePhoto(place, 'Porto');
  expect(calls).toHaveLength(2); // second call served from memory, nothing counted
  expect(getGoogleState().usage.counts['place-photos']).toBe(1);
});

it('stops at the cap and falls back (returns null) without calling Google', async () => {
  fakeGoogle();
  await setGoogleKey('K');
  await setGoogleSettings({ preferGoogle: false, caps: { 'place-photos': 1, 'text-search-pro': 100 } });
  expect(await googlePhoto(place, 'Porto')).not.toBeNull();
  const before = calls.length;
  expect(await googlePhoto({ ...place, id: 'p2' }, 'Porto')).toBeNull(); // search counted, photo cap hit
  expect(calls.length).toBe(before + 1);
  expect(await googlePhoto({ ...place, id: 'p3' }, 'Porto')).toBeNull();
  expect(getGoogleState().usage.counts['place-photos']).toBe(1);
});

it('pauses Google and explains when the key is refused', async () => {
  fakeGoogle({ search: 403 });
  await setGoogleKey('K');
  expect(await googlePhoto(place, 'Porto')).toBeNull();
  expect(getGoogleState().problem).toMatch(/Places API \(New\) is enabled/);
  const n = calls.length;
  await googlePhoto({ ...place, id: 'p9' }, 'Porto');
  expect(calls.length).toBe(n);
});

it('checks a key without counting anything', async () => {
  fakeGoogle();
  expect(await checkGoogleKey('K')).toEqual({ ok: true });
  expect((calls[0].init.headers as Record<string, string>)['X-Goog-FieldMask']).toBe('places.id');
  fakeGoogle({ search: 403 });
  expect((await checkGoogleKey('K')) as { ok: false }).toMatchObject({ ok: false });
  expect(getGoogleState().usage.counts).toEqual({});
});

it('never stores Google content, only the key, settings and counters', async () => {
  fakeGoogle();
  await setGoogleKey('K');
  await googlePhoto(place, 'Porto');
  const AsyncStorage = require('@react-native-async-storage/async-storage');
  const keys: string[] = await AsyncStorage.getAllKeys();
  const stored = (await Promise.all(keys.map((k) => AsyncStorage.getItem(k)))).join('|');
  expect(stored).not.toMatch(/googleusercontent|Livraria Lello|maps\.google/);
});

it('shares one search between the photo and the description, and counts the description product', async () => {
  fakeGoogle();
  await setGoogleKey('K');
  await googlePhoto(place, 'Porto');
  const s = await googleSummary(place, 'Porto');
  expect(s).toEqual({ text: 'Neo-Gothic bookshop with a famous red staircase.', mapsUri: 'https://maps.google.com/?cid=1' });
  expect(getGoogleState().usage.counts).toEqual({ 'text-search-pro': 1, 'place-photos': 1, 'place-details-atmosphere': 1 });
  const details = calls.find((c) => c.url.endsWith('/places/ChIJ1'))!;
  expect((details.init.headers as Record<string, string>)['X-Goog-FieldMask']).toBe('rating,userRatingCount,reviewSummary,reviews,editorialSummary,googleMapsUri');
  await googleSummary(place, 'Porto');
  expect(calls).toHaveLength(3);
});

it('asks Google for no description when descriptions are switched off', async () => {
  fakeGoogle();
  await setGoogleKey('K');
  await setGoogleSettings({ preferGoogle: false, caps: {}, descriptions: false });
  expect(await googleSummary(place, 'Porto')).toBeNull();
  expect(calls).toHaveLength(0);
});

describe('ratings, reviews and the photo gallery', () => {
  const { googleDetails, googleGallery, googleShot } = require('../src/services/googlePlaces');

  it('returns rating, count and reviews from the one details call', async () => {
    fakeGoogle();
    global.fetch = jest.fn(async (url: string) => {
      calls.push({ url: String(url), init: {} });
      if (String(url).includes('searchText')) return resp(200, searchOk);
      return resp(200, {
        rating: 4.4,
        userRatingCount: 61234,
        googleMapsUri: 'https://maps.google.com/?cid=1',
        reviews: [
          { rating: 5, text: { text: 'Beautiful staircase and the queue moves fast in the morning.' }, authorAttribution: { displayName: 'Rui', uri: 'https://maps.google.com/u/1' }, relativePublishTimeDescription: 'a month ago' },
        ],
      });
    }) as never;
    await setGoogleKey('K');
    const d = await googleDetails(place, 'Porto');
    expect(d).toMatchObject({ rating: 4.4, ratingCount: 61234, reviews: [{ author: 'Rui', rating: 5, when: 'a month ago' }] });
    expect(getGoogleState().usage.counts['place-details-atmosphere']).toBe(1);
    await googleDetails(place, 'Porto');
    expect(getGoogleState().usage.counts['place-details-atmosphere']).toBe(1); // remembered for the session
  });

  it('lists gallery photos at no cost and pays for each image only once, when shown', async () => {
    fakeGoogle();
    global.fetch = jest.fn(async (url: string) => {
      calls.push({ url: String(url), init: {} });
      if (String(url).includes('searchText')) return resp(200, { places: [{ ...searchOk.places[0], photos: [{ name: 'places/X/photos/A' }, { name: 'places/X/photos/B' }] }] });
      return resp(200, { photoUri: 'https://lh3.googleusercontent.com/abc' });
    }) as never;
    await setGoogleKey('K');
    const photos = await googleGallery(place, 'Porto');
    expect(photos.map((p: { photoName: string }) => p.photoName)).toEqual(['places/X/photos/A', 'places/X/photos/B']);
    expect(getGoogleState().usage.counts['place-photos'] ?? 0).toBe(0);
    await googleShot(photos[1]);
    await googleShot(photos[1]);
    expect(getGoogleState().usage.counts['place-photos']).toBe(1);
  });
});
