import { parseDetails, ratingLabel, searchPhotos } from '../src/core/googlePlaces';
import { parseCommonsGallery, samePhoto } from '../src/core/photos';
import { orderSlides } from '../src/state/useGooglePhoto';

describe('parseDetails', () => {
  it('keeps the review summary with its disclosure and drops single reviews then', () => {
    const d = parseDetails({
      rating: 4.7,
      userRatingCount: 1200,
      reviewSummary: { text: { text: 'People love the views from the top.' }, disclosureText: { text: 'Summarized with Gemini' }, reviewsUri: 'https://maps.google.com/r' },
      reviews: [{ text: { text: 'A long enough review text to be kept by the parser.' } }],
    });
    expect(d.reviewSummary).toEqual({ text: 'People love the views from the top.', disclosure: 'Summarized with Gemini', reviewsUri: 'https://maps.google.com/r', flagUri: undefined });
    expect(d.reviews).toEqual([]);
  });

  it('keeps up to two useful reviews, skips very short ones and trims long ones', () => {
    const long = 'Great view. '.repeat(40);
    const d = parseDetails({
      reviews: [
        { text: { text: 'Nice!' } },
        { rating: 4, text: { text: long }, authorAttribution: { displayName: 'Ana' } },
        { text: { text: 'The tiles inside are worth the short wait at the door.' } },
        { text: { text: 'A third useful review that should not be included here.' } },
      ],
    });
    expect(d.reviews).toHaveLength(2);
    expect(d.reviews[0].text.length).toBeLessThanOrEqual(258);
    expect(d.reviews[0].text.endsWith('…')).toBe(true);
    expect(d.reviews[1].author).toBe('A Google user');
  });

  it('copes with an empty answer', () => {
    expect(parseDetails(undefined)).toEqual({ rating: undefined, ratingCount: undefined, editorial: undefined, reviewSummary: undefined, reviews: [], mapsUri: undefined });
  });
});

it('labels ratings', () => {
  expect(ratingLabel(4.62, 12345)).toBe('4.6 (12,345)');
  expect(ratingLabel(4, undefined)).toBe('4.0');
  expect(ratingLabel(undefined, 3)).toBeUndefined();
});

it('lists every photo of the matched place, in Google order', () => {
  const json = { places: [{ id: 'C', displayName: { text: 'Torre dos Clérigos' }, location: { latitude: 41.1457, longitude: -8.6143 }, googleMapsUri: 'u', photos: [{ name: 'p/1', authorAttributions: [{ displayName: 'Ana', uri: 'a' }] }, { name: 'p/2' }, { name: 'p/3' }] }] };
  const photos = searchPhotos(json, { name: 'Torre dos Clérigos', location: { lat: 41.1457, lng: -8.6143 } }, 2);
  expect(photos.map((p) => p.photoName)).toEqual(['p/1', 'p/2']);
  expect(photos[1].authorName).toBe('a Google Maps contributor');
});

describe('Commons gallery', () => {
  const page = (title: string, w: number, h: number, cats: string[] = []) => ({
    title,
    imageinfo: [{ thumburl: `https://upload.wikimedia.org/thumb/${title}/960px-${title}`, descriptionurl: `https://commons.wikimedia.org/wiki/${title}`, width: w, height: h }],
    categories: cats.map((c) => ({ title: c })),
  });

  it('puts featured and quality photos first, then wide views; close-up details last; no maps or drawings', () => {
    const json = {
      query: {
        pages: [
          page('File:Tower detail plaque.jpg', 4000, 3000),
          page('File:Tower from river.jpg', 4000, 3000),
          page('File:Tower portrait.jpg', 1000, 2000),
          page('File:Tower QI.jpg', 1000, 1500, ['Category:Quality images']),
          page('File:Tower FP.jpg', 1000, 1500, ['Category:Featured pictures on Wikimedia Commons']),
          page('File:Tower location map.png', 2000, 2000),
          page('File:Tower plan.svg', 2000, 2000),
        ],
      },
    };
    const titles = parseCommonsGallery(json).map((p) => p.page.split('/').pop());
    expect(titles).toEqual(['File:Tower FP.jpg', 'File:Tower QI.jpg', 'File:Tower from river.jpg', 'File:Tower portrait.jpg', 'File:Tower detail plaque.jpg']);
  });

  it('knows a thumbnail and a FilePath link are the same picture', () => {
    expect(samePhoto('https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Torre_A.jpg/960px-Torre_A.jpg', 'https://commons.wikimedia.org/wiki/Special:FilePath/Torre%20A.jpg?width=640')).toBe(true);
    expect(samePhoto('https://x/960px-Torre_A.jpg', 'https://x/960px-Torre_B.jpg')).toBe(false);
  });
});

describe('orderSlides', () => {
  const hit = (name: string) => ({ url: `https://commons.wikimedia.org/wiki/Special:FilePath/${name}?width=640`, page: 'p', credit: 'c' });
  const g = (name: string) => ({ photoName: name, placeName: 'n', googleMapsUri: 'u', authorName: 'a' });

  it('shows the place photo, then free best photos, then Google, without repeats', () => {
    const s = orderSlides({ url: hit('A.jpg').url }, [hit('A.jpg'), hit('B.jpg')], [g('g1')], false);
    expect(s.map((x) => (x.kind === 'free' ? x.photo.url.split('/').pop() : x.photo.photoName))).toEqual(['A.jpg?width=640', 'B.jpg?width=640', 'g1']);
  });

  it('puts Google first when preferred, and a photo only taken nearby last', () => {
    const s = orderSlides({ url: hit('N.jpg').url, nearby: true }, [hit('B.jpg')], [g('g1')], true);
    expect(s.map((x) => x.kind)).toEqual(['google', 'free', 'free']);
    expect(s[2]).toMatchObject({ nearby: true });
  });

  it('starts with Google when there is no free photo of the place itself', () => {
    const s = orderSlides({ url: hit('N.jpg').url, nearby: true }, [], [g('g1')], false);
    expect(s.map((x) => x.kind)).toEqual(['google', 'free']);
  });
});
