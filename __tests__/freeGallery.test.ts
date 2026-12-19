import { freeGallery, resetGallerySession } from '../src/data/sources/gallery';

const resp = (body: unknown) => ({ ok: true, status: 200, text: async () => JSON.stringify(body), json: async () => body });

beforeEach(async () => {
  await require('@react-native-async-storage/async-storage').clear();
  resetGallerySession();
});

it('collects the Wikidata photo and the best category photos, then remembers them on the device', async () => {
  const urls: string[] = [];
  global.fetch = jest.fn(async (url: string) => {
    urls.push(String(url));
    if (String(url).includes('wikidata')) return resp({ entities: { Q1: { claims: { P18: [{ mainsnak: { datavalue: { value: 'Main.jpg' } } }], P373: [{ mainsnak: { datavalue: { value: 'Torre' } } }] } } } });
    return resp({ query: { pages: [{ title: 'File:View.jpg', imageinfo: [{ thumburl: 'https://upload.wikimedia.org/x/960px-View.jpg', descriptionurl: 'https://commons.wikimedia.org/wiki/File:View.jpg', width: 3000, height: 2000 }] }] } });
  }) as never;
  const photos = await freeGallery({ id: 'a1', wikidata: 'Q1' });
  expect(photos.map((p) => p.url)).toEqual([expect.stringContaining('Main.jpg'), 'https://upload.wikimedia.org/x/960px-View.jpg']);
  expect(urls[1]).toContain(encodeURIComponent('Category:Torre'));
  resetGallerySession();
  await freeGallery({ id: 'a1', wikidata: 'Q1' });
  expect(urls).toHaveLength(2);
});

it('saves nothing when offline, so it tries again later', async () => {
  global.fetch = jest.fn(async () => {
    throw new Error('offline');
  }) as never;
  expect(await freeGallery({ id: 'a2', commonsCategory: 'Torre' })).toEqual([]);
  resetGallerySession();
  await freeGallery({ id: 'a2', commonsCategory: 'Torre' });
  expect(global.fetch).toHaveBeenCalledTimes(2);
});
