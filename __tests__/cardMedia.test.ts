import {
  exactLabel, factsLine, fromWikidataDescription, hasRealDescription, isLikelyNotAPhoto, osmFacts, textCredit, usefulWikidataDescription, withArea,
} from '../src/core/describe';
import { commonsNearUrl, mapillaryUrl, parseArticleSearch, parseCommonsNear, parseMapillary, parseWikidataImages, wikidataImagesUrl , commonsCategory, commonsCategoryUrl, parseCommonsCategory, parseCommonsNearby, parseWikidataCategories } from '../src/core/photos';
import { matchListing, parseGuidesNear, parseListings, parseWikitexts, plainText } from '../src/core/wikivoyage';
import { keepTop, type RankedCard } from '../src/core/deck';
import { scoreAttraction } from '../src/core/scoring';
import { applyMedia , waitForPhotos, withPhotos, resetPhotoSession } from '../src/data/sources/photos';
import { applyWikiText } from '../src/data/sources/live/liveCity';
import type { Attraction } from '../src/core/types';

describe('lines built from OpenStreetMap tags', () => {
  it('uses only facts that are tagged', () => {
    const tags = { amenity: 'restaurant', cuisine: 'portuguese;seafood', outdoor_seating: 'yes', 'diet:vegetarian': 'yes', 'addr:street': 'Rua das Flores' };
    expect(osmFacts(tags)).toEqual(['Outdoor seating', 'Vegetarian options']);
    expect(factsLine(tags, 'Restaurant', 'Porto')).toBe('Portuguese and seafood restaurant in Porto. On Rua das Flores. Outdoor seating, vegetarian options.');
    expect(factsLine({}, 'Park', 'Porto')).toBe('Park in Porto.');
  });
  it('names the exact kind and keeps names as written', () => {
    expect(exactLabel({ tourism: 'artwork', artwork_type: 'mural' }, 'Public artwork')).toBe('Mural');
    expect(exactLabel({ amenity: 'place_of_worship', religion: 'christian', denomination: 'catholic' }, 'x')).toBe('Catholic church');
    const line = factsLine({ start_date: '1890', artist_name: 'Jorge Colaço', fee: 'no', inscription: 'Aos mortos' }, 'Statue', 'Porto');
    expect(line).toBe('Statue in Porto. From 1890, Artist: Jorge Colaço, free to enter. Inscription: “Aos mortos”.');
  });
  it('adds the neighborhood to built lines only', () => {
    const a = { description: 'Bar in Porto. Live music.', descriptionSource: { kind: 'osm-facts' } } as Attraction;
    expect(withArea(a, 'Cedofeita', 'Porto')).toBe('Bar in Cedofeita, Porto. Live music.');
    expect(withArea({ ...a, descriptionSource: { kind: 'wikipedia' } }, 'Cedofeita', 'Porto')).toBe(a.description);
    expect(withArea(a, undefined, 'Porto')).toBe(a.description);
  });
  it('tells real text from built or old generic text', () => {
    expect(hasRealDescription({ description: 'x', descriptionSource: { kind: 'osm-facts' } })).toBe(false);
    expect(hasRealDescription({ description: 'Café in Porto. Listed on OpenStreetMap; details not yet verified.' })).toBe(false);
    expect(hasRealDescription({ description: 'A lovely seed description.' })).toBe(true);
    expect(hasRealDescription({ description: 'x', descriptionSource: { kind: 'wikivoyage' } })).toBe(true);
    expect(textCredit({ kind: 'osm-facts' })).toBe('Built from OpenStreetMap details');
  });
  it('uses Wikidata descriptions that say something', () => {
    expect(usefulWikidataDescription('Gothic cathedral in Barcelona, Spain')).toBe(true);
    expect(usefulWikidataDescription('Wikimedia disambiguation page')).toBe(false);
    expect(usefulWikidataDescription('building')).toBe(false);
    expect(fromWikidataDescription('gothic cathedral in Barcelona', ['From 1298', 'Heritage-listed'])).toBe('Gothic cathedral in Barcelona. From 1298, heritage-listed.');
  });
  it('does not count logos, maps or coats of arms as photos', () => {
    expect(isLikelyNotAPhoto('https://upload.wikimedia.org/wikipedia/commons/8/8f/Art_Institute_of_Chicago_Logo.png')).toBe(true);
    expect(isLikelyNotAPhoto('https://x/thumb/d/d4/US_66.svg/960px-US_66.svg.png')).toBe(true);
    expect(isLikelyNotAPhoto('https://x/Coat_of_arms_of_Porto.png')).toBe(true);
    expect(isLikelyNotAPhoto('https://x/Shedd_Aquarium_E.jpg')).toBe(false);
  });
});

describe('Wikipedia text and Wikidata lines during the city load', () => {
  it('prefers English Wikipedia, then Wikidata, and skips logo thumbnails', () => {
    const mk = (id: string, extra: Partial<Attraction> = {}) => ({ id, name: id, description: `${id} in X.`, descriptionSource: { kind: 'osm-facts' }, facts: ['From 1900'], ...extra }) as Attraction;
    const xs = [mk('a'), mk('b', { wikidata: 'Q2' }), mk('c', { wikidata: 'Q3' })];
    const sums = new Map([
      ['a', { extract: 'A is a museum.', url: 'https://en.wikipedia.org/wiki/A', lang: 'en', thumbnail: 'https://x/A_logo.png' }],
      ['c', { extract: 'C es un museo.', url: 'https://es.wikipedia.org/wiki/C', lang: 'es', thumbnail: 'https://x/C.jpg' }],
    ]);
    applyWikiText(xs, sums, new Map([['b', 'art museum in X'], ['c', 'history museum in X']]));
    expect(xs[0]).toMatchObject({ description: 'A is a museum.', descriptionSource: { kind: 'wikipedia' } });
    expect(xs[0].photoUrl).toBeUndefined();
    expect(xs[1]).toMatchObject({ description: 'Art museum in X. From 1900.', descriptionSource: { kind: 'wikidata', url: 'https://www.wikidata.org/wiki/Q2' } });
    expect(xs[2]).toMatchObject({ description: 'History museum in X. From 1900.', photoUrl: 'https://x/C.jpg' });
  });
});

describe('more free photo sources', () => {
  it('Wikipedia article next to the place gives photo and text only on a name match', () => {
    const json = { query: { pages: [{ title: 'Porto', extract: 'Porto is a city.', thumbnail: { source: 'https://x/porto.jpg' } }, { title: 'Café Majestic', extract: 'Café Majestic is a historic café on Rua de Santa Catarina.', thumbnail: { source: 'https://x/m.jpg' } }] } };
    const r = parseArticleSearch(json, 'Café Majestic', (s) => s);
    expect(r.photo?.url).toBe('https://x/m.jpg');
    expect(r.text).toEqual({ text: 'Café Majestic is a historic café on Rua de Santa Catarina.', kind: 'wikipedia', url: 'https://en.wikipedia.org/wiki/Caf%C3%A9_Majestic' });
    expect(parseArticleSearch(json, 'Some Bar', (s) => s)).toEqual({});
  });
  it('Commons photo nearby only when its file name names the place', () => {
    expect(commonsNearUrl(41, -8)).toContain('ggsnamespace=6');
    const json = { query: { pages: [
      { title: 'File:Rua das Flores 2019.jpg', imageinfo: [{ thumburl: 'https://c/1.jpg', descriptionurl: 'https://c/p1' }] },
      { title: 'File:Livraria Lello logo.png', imageinfo: [{ thumburl: 'https://c/2.png' }] },
      { title: 'File:Livraria Lello - interior, Porto.jpg', imageinfo: [{ thumburl: 'https://c/3.jpg', descriptionurl: 'https://c/p3' }] },
    ] } };
    expect(parseCommonsNear(json, 'Livraria Lello')).toEqual({ url: 'https://c/3.jpg', page: 'https://c/p3', credit: 'Image via Wikimedia Commons' });
    expect(parseCommonsNear(json, 'Café Guarany')).toBeUndefined();
  });
  it('Wikidata main image (P18)', () => {
    expect(wikidataImagesUrl(['Q1', 'Q2'])).toContain('ids=Q1%7CQ2');
    const json = { entities: { Q1: { claims: { P18: [{ mainsnak: { datavalue: { value: 'Sé do Porto.jpg' } } }] } }, Q2: { claims: { P18: [{ mainsnak: { datavalue: { value: 'Logo.svg' } } }] } }, Q3: {} } };
    const m = parseWikidataImages(json);
    expect([...m.keys()]).toEqual(['Q1']);
    expect(m.get('Q1')!.url).toContain('Special:FilePath/S%C3%A9_do_Porto.jpg');
  });
  it('Mapillary pictures are labelled as taken near the place', () => {
    expect(mapillaryUrl(41, -8, 'TOKEN')).toContain('access_token=TOKEN');
    const hit = parseMapillary({ data: [{ id: '7', thumb_1024_url: 'https://m/7.jpg', creator: { username: 'ana' } }] })!;
    expect(hit).toEqual({ url: 'https://m/7.jpg', page: 'https://www.mapillary.com/app/?pKey=7', credit: 'Street view near here: ana · Mapillary, CC BY-SA' });
    expect(parseMapillary({ data: [] })).toBeUndefined();
  });
});

describe('Wikivoyage listings', () => {
  const text = `==See==
* {{see | name=Livraria Lello | alt=Lello Bookshop | lat=41.1469 | long=-8.6149 | image=Livraria Lello.jpg | content=One of the most beautiful bookshops in the world, with a [[Art Nouveau|neo-Gothic]] staircase. {{price|5}} '''Entry €5'''. }}
* {{eat | name=Café Guarany | content=Historic café from 1933 with live music some evenings. }}
* {{sleep | name=Hotel X | content=Rooms. }}
* {{listing | type=drink | name=Maus Hábitos | lat=41.148 | long=-8.606 | content= }}`;
  const ls = parseListings(text, 'Porto/Baixa');
  it('reads see/eat/drink listings and drops hotels', () => {
    expect(ls.map((l) => l.name)).toEqual(['Livraria Lello', 'Café Guarany', 'Maus Hábitos']);
    expect(ls[0]).toMatchObject({ type: 'see', alt: 'Lello Bookshop', location: { lat: 41.1469, lng: -8.6149 }, image: 'Livraria Lello.jpg', page: 'Porto/Baixa' });
    expect(ls[0].content).toBe('One of the most beautiful bookshops in the world, with a neo-Gothic staircase. Entry €5.');
    expect(ls[2].type).toBe('drink');
  });
  it('matches by name and distance, or exact name without coordinates', () => {
    expect(matchListing(ls, { name: 'Livraria Lello', location: { lat: 41.147, lng: -8.615 } })?.name).toBe('Livraria Lello');
    expect(matchListing(ls, { name: 'Livraria Lello', location: { lat: 41.2, lng: -8.615 } })).toBeUndefined();
    expect(matchListing(ls, { name: 'Café Guarany', location: { lat: 41.15, lng: -8.61 } })?.name).toBe('Café Guarany');
    expect(matchListing(ls, { name: 'Guarany', location: { lat: 41.15, lng: -8.61 } })).toBeUndefined();
  });
  it('parses API answers and markup', () => {
    expect(parseGuidesNear({ query: { geosearch: [{ title: 'Porto' }, { title: 'Porto/Ribeira' }] } })).toEqual(['Porto', 'Porto/Ribeira']);
    expect(parseWikitexts({ query: { pages: [{ title: 'Porto', revisions: [{ slots: { main: { content: 'x' } } }] }, { title: 'Nope' }] } })).toEqual([{ title: 'Porto', text: 'x' }]);
    expect(plainText("A [[b|c]] [http://x.y site] ''d''<ref>r</ref>")).toBe('A c site d');
  });
});

describe('putting found media onto places', () => {
  it('fills gaps but never replaces real text or an existing photo; reads old photo-only caches', () => {
    const xs = [
      { id: '1', name: 'A', description: 'Bar in X.', descriptionSource: { kind: 'osm-facts' } },
      { id: '2', name: 'B', description: 'Real.', descriptionSource: { kind: 'wikipedia' }, photoUrl: 'keep' },
      { id: '3', name: 'C', description: 'Bar in X.', descriptionSource: { kind: 'osm-facts' } },
    ] as Attraction[];
    const out = applyMedia(xs, {
      '1': { photo: { url: 'u1', page: 'p1', credit: 'Street view near here: Mapillary, CC BY-SA' }, text: { text: 'Cosy bar.', kind: 'wikivoyage', url: 'w' } },
      '2': { photo: { url: 'u2', page: 'p2', credit: 'c' }, text: { text: 'Other', kind: 'wikivoyage', url: 'w' } },
      '3': { url: 'u3', page: 'p3', credit: 'Image via Wikipedia' },
    });
    expect(out[0]).toMatchObject({ photoUrl: 'u1', photoKind: 'nearby', description: 'Cosy bar.', descriptionSource: { kind: 'wikivoyage', url: 'w' } });
    expect(out[1]).toMatchObject({ photoUrl: 'keep', description: 'Real.' });
    expect(out[2]).toMatchObject({ photoUrl: 'u3', description: 'Bar in X.' });
  });
});

describe('ranking and the card on screen', () => {
  const base = { id: 'x', name: 'X', categories: ['food'], tags: [], location: { lat: 0, lng: 0 }, cost: 1, indoor: true } as unknown as Attraction;
  const ctx = { start: { lat: 0, lng: 0 }, walking: 'moderate', transport: 'walk', budget: 'medium', rainExpected: false } as const;
  const profile = { categoryWeights: {}, tagWeights: {}, swipes: [] } as never;
  it('places with neither a photo nor real text rank lower', () => {
    const bare = scoreAttraction(profile, { ...base, description: 'Bar in X.', descriptionSource: { kind: 'osm-facts' } }, ctx);
    const withText = scoreAttraction(profile, { ...base, description: 'Real.', descriptionSource: { kind: 'wikivoyage' } }, ctx);
    const withPhoto = scoreAttraction(profile, { ...base, description: 'Bar in X.', descriptionSource: { kind: 'osm-facts' }, photoUrl: 'p' }, ctx);
    expect(bare.media).toBe(-1);
    expect(withText.total - bare.total).toBe(1);
    expect(withPhoto.media).toBe(0);
  });
  it('keeps the shown card on top when the deck re-ranks without a swipe', () => {
    const card = (id: string) => ({ attraction: { id } as Attraction, score: 0, variety: false }) as RankedCard;
    const ranked = [card('b'), card('a'), card('c')];
    expect(keepTop(ranked, { id: 'a', swipes: 3 }, 3).map((c) => c.attraction.id)).toEqual(['a', 'b', 'c']);
    expect(keepTop(ranked, { id: 'a', swipes: 2 }, 3)).toBe(ranked); // after a swipe, the new ranking wins
    expect(keepTop(ranked, { id: 'z', swipes: 3 }, 3)).toBe(ranked);
  });
});

import { tagsByIdQuery } from '../src/data/sources/live/overpass';
import { seeded, shade } from '../src/components/PlaceArt';

describe('what a place is, from its tags', () => {
  it('turns vague kinds into the real thing, with style and dedication', () => {
    expect(exactLabel({ tourism: 'attraction', amenity: 'theatre' }, 'Sight')).toBe('Theatre');
    expect(exactLabel({ tourism: 'attraction', railway: 'funicular' }, 'Sight')).toBe('Funicular railway');
    expect(exactLabel({ historic: 'yes', bridge: 'yes' }, 'Monument')).toBe('Bridge');
    expect(exactLabel({ amenity: 'place_of_worship', religion: 'christian', 'building:architecture': 'baroque' }, 'x')).toBe('Baroque church');
    expect(exactLabel({ tourism: 'attraction' }, 'Sight')).toBe('Sight');
    expect(factsLine({ historic: 'memorial', memorial: 'statue', subject: 'Infante Dom Henrique' }, 'Monument', 'Porto')).toBe('Memorial statue in Porto. Dedicated to Infante Dom Henrique.');
  });
});

describe('Commons categories and photos taken at the spot', () => {
  it('reads categories from OSM and Wikidata', () => {
    expect(commonsCategory({ wikimedia_commons: 'Category:Palácio da Bolsa no Porto' })).toBe('Palácio da Bolsa no Porto');
    expect(commonsCategory({ wikimedia_commons: 'File:x.jpg' })).toBeUndefined();
    expect(commonsCategoryUrl('A B')).toContain('gcmtitle=Category%3AA+B');
    expect(parseWikidataCategories({ entities: { Q1: { claims: { P373: [{ mainsnak: { datavalue: { value: 'Torre de Belém' } } }] } }, Q2: {} } })).toEqual(new Map([['Q1', 'Torre de Belém']]));
  });
  it('picks a real photo from the category', () => {
    const json = { query: { pages: [{ title: 'File:Logo.svg', imageinfo: [{ thumburl: 'https://c/l.png' }] }, { title: 'File:Bolsa 1.jpg', imageinfo: [{ thumburl: 'https://c/b.jpg', descriptionurl: 'https://c/pb' }] }] } };
    expect(parseCommonsCategory(json)).toEqual({ url: 'https://c/b.jpg', page: 'https://c/pb', credit: 'Image via Wikimedia Commons' });
  });
  it('takes the closest photo within 40 m and labels it as taken near here', () => {
    const at = { lat: 41.0, lng: -8.0 };
    const json = { query: { pages: [
      { title: 'File:Far.jpg', imageinfo: [{ thumburl: 'https://c/far.jpg' }], coordinates: [{ lat: 41.001, lon: -8.0 }] },
      { title: 'File:Close.jpg', imageinfo: [{ thumburl: 'https://c/close.jpg' }], coordinates: [{ lat: 41.0001, lon: -8.0 }] },
      { title: 'File:Closer map.jpg', imageinfo: [{ thumburl: 'https://c/m.jpg' }], coordinates: [{ lat: 41.0, lon: -8.0 }] },
    ] } };
    expect(parseCommonsNearby(json, at)).toEqual({ url: 'https://c/close.jpg', page: expect.any(String), credit: 'Photo taken near here · Wikimedia Commons' });
    expect(parseCommonsNearby({ query: { pages: [json.query.pages[0]] } }, at)).toBeUndefined();
  });
  it('asks Overpass for known elements by id', () => {
    expect(tagsByIdQuery(['node/1', 'way/2', 'node/3'])).toBe('[out:json][timeout:60];(node(id:1,3);way(id:2););out tags;');
  });
});

describe('the illustration for places with no photo', () => {
  it('is the same for a place every time and different between places', () => {
    const a = seeded('osm:1'), b = seeded('osm:1'), c = seeded('osm:2');
    expect([a(), a()]).toEqual([b(), b()]);
    expect(seeded('osm:1')()).not.toBe(c());
    expect(shade('#000000', 0.5)).toBe('#808080');
    expect(shade('#ffffff', -1)).toBe('#000000');
  });
});

describe('older saved and shipped places are upgraded on the device', () => {
  it('re-reads OSM tags once, replaces the old filler line and fills Wikidata text', async () => {
    await require('@react-native-async-storage/async-storage').clear();
    resetPhotoSession();
    const urls: string[] = [];
    global.fetch = jest.fn(async (url: string) => {
      urls.push(String(url));
      const body = String(url).includes('interpreter')
        ? { elements: [{ type: 'node', id: 5, tags: { amenity: 'cafe', name: 'Café Piolho', cuisine: 'portuguese', outdoor_seating: 'yes' } }, { type: 'way', id: 6, tags: { historic: 'castle', name: 'Castelo', wikidata: 'Q9' } }] }
        : String(url).includes('wbgetentities') && String(url).includes('descriptions')
          ? { entities: { Q9: { descriptions: { en: { value: 'medieval castle in Porto, Portugal' } } } } }
          : {};
      return { ok: true, status: 200, text: async () => JSON.stringify(body) };
    }) as never;
    const old = (id: string, ref: string, name: string, cat: string) =>
      ({ id, name, categories: [cat], tags: [], location: { lat: 41.15, lng: -8.61 }, neighborhoodId: 'n1', description: `X in Porto. Listed on OpenStreetMap; details not yet verified.`, source: { kind: 'osm-overpass', ref, verified: false } }) as unknown as Attraction;
    const xs = [old('a', 'node/5', 'Café Piolho', 'food'), old('b', 'way/6', 'Castelo', 'history')];
    const dest = { id: 'osm-up', center: { lat: 41.15, lng: -8.61 }, name: 'Porto' };
    const areas = [{ properties: { id: 'n1', name: 'Cedofeita' } }] as never;
    await withPhotos(dest, xs, areas);
    await waitForPhotos('osm-up');
    resetPhotoSession();
    const [cafe, castle] = await withPhotos(dest, xs, areas);
    expect(cafe).toMatchObject({ description: 'Portuguese café in Cedofeita, Porto. Outdoor seating.', descriptionSource: { kind: 'osm-facts' }, facts: ['Outdoor seating'] });
    expect(castle).toMatchObject({ description: 'Medieval castle in Porto, Portugal.', descriptionSource: { kind: 'wikidata' }, wikidata: 'Q9' });
    expect(urls.filter((u) => u.includes('interpreter'))).toHaveLength(1);
  });
});
