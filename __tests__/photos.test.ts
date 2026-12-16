import { commonsPhoto, geosearchUrl, nameMatches, parseGeosearch } from '../src/core/photos';
import { applyPhotos } from '../src/data/sources/photos';
import type { Attraction } from '../src/core/types';

describe('commons photos from OSM tags', () => {
  it('accepts Commons files only', () => {
    const a = commonsPhoto({ wikimedia_commons: 'File:Torre de Belém.jpg' })!;
    expect(a.url).toBe('https://commons.wikimedia.org/wiki/Special:FilePath/Torre_de_Bel%C3%A9m.jpg?width=640');
    expect(a.page).toContain('commons.wikimedia.org/wiki/File:');
    expect(commonsPhoto({ image: 'https://commons.wikimedia.org/wiki/File:A%20b.PNG' })?.url).toContain('A_b.PNG');
    expect(commonsPhoto({ image: 'https://example.com/pic.jpg' })).toBeUndefined();
    expect(commonsPhoto({ wikimedia_commons: 'Category:Porto' })).toBeUndefined();
    expect(commonsPhoto({ wikimedia_commons: 'File:notes.pdf' })).toBeUndefined();
    expect(commonsPhoto({})).toBeUndefined();
  });
});

describe('name matching', () => {
  it('matches the same place, not a neighbour', () => {
    expect(nameMatches('Livraria Lello', 'Livraria Lello')).toBe(true);
    expect(nameMatches('The Dom Luís I Bridge', 'Dom Luís I Bridge')).toBe(true);
    expect(nameMatches('Café Majestic', 'Café Majestic (Porto)')).toBe(true);
    expect(nameMatches('Clérigos Tower', 'Clérigos Church and Tower')).toBe(false);
    expect(nameMatches('Joe', 'Joe Biden')).toBe(false);
    expect(nameMatches('Bar', 'Porto')).toBe(false);
    expect(nameMatches('', 'x')).toBe(false);
  });
});

describe('geosearch', () => {
  it('builds a query and picks only a matching article with an image', () => {
    expect(geosearchUrl(41.1, -8.6)).toContain('ggscoord=41.1%7C-8.6');
    const json = { query: { pages: [{ title: 'Porto' , thumbnail: { source: 'https://x/p.jpg' } }, { title: 'Livraria Lello', thumbnail: { source: 'https://x/l.jpg' } }, { title: 'Livraria Lello no image' }] } };
    expect(parseGeosearch(json, 'Livraria Lello')).toMatchObject({ url: 'https://x/l.jpg', credit: 'Image via Wikipedia', page: 'https://en.wikipedia.org/wiki/Livraria_Lello' });
    expect(parseGeosearch(json, 'Some Cafe')).toBeUndefined();
    expect(parseGeosearch({}, 'x')).toBeUndefined();
  });
});

it('applies found photos without replacing existing ones', () => {
  const a = [{ id: '1', name: 'A' }, { id: '2', name: 'B', photoUrl: 'keep' }] as Attraction[];
  const out = applyPhotos(a, { '1': { url: 'u1', page: 'p1', credit: 'c' }, '2': { url: 'u2', page: 'p2', credit: 'c' } });
  expect(out[0]).toMatchObject({ photoUrl: 'u1', photoPage: 'p1', photoCredit: 'c' });
  expect(out[1].photoUrl).toBe('keep');
});
