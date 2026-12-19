import { isChain, isChainName, isFoodOrDrink } from '../src/core/chains';
import { createProfile, scoreAttraction, WEIGHTS } from '../src/core/scoring';
import { classify, notability, parseAttractions, sightsQuery, type OsmElement } from '../src/data/sources/live/overpass';
import { liveAttractionSource } from '../src/data/sources/live';
import type { Attraction, Destination } from '../src/core/types';

describe('chains', () => {
  it('recognises well-known chains by name, with accents and punctuation', () => {
    for (const n of ['Caffè Nero', 'Cafe Nero', 'Costa Coffee', "McDonald's", 'Starbucks Reserve', 'Pret A Manger', "Nando's", 'The Wetherspoon']) {
      expect(isChainName(n)).toBe(true);
    }
    expect(isChainName("McDonald's Old Market")).toBe(true);
  });
  it('does not flag independent places with similar words', () => {
    for (const n of ['Costanza Bakery', 'The Pretty Pig', 'Paulo’s Taverna', 'Leonardo Trattoria', 'Underground Records Cafe Bar']) {
      expect(isChainName(n)).toBe(false);
    }
    expect(isChainName(undefined)).toBe(false);
  });
  it('uses OpenStreetMap brand tags', () => {
    expect(isChain({ name: 'Fresh Beans', 'brand:wikidata': 'Q123' })).toBe(true);
    expect(isChain({ name: 'Local Roasters', brand: 'Local Roasters' })).toBe(false); // a lone brand tag on a one-off isn't enough
    expect(isChain({ name: 'Caffè Nero', brand: 'Caffè Nero' })).toBe(true);
    expect(isChain({ name: 'Tiny Cafe' })).toBe(false);
  });
  it('only applies to food and drink', () => {
    expect(isFoodOrDrink(['food'])).toBe(true);
    expect(isFoodOrDrink(['nightlife'])).toBe(true);
    expect(isFoodOrDrink(['history', 'art'])).toBe(false);
  });
});

const el = (id: number, tags: Record<string, string>): OsmElement => ({ type: 'node', id, lat: 51.45, lon: -2.58, tags });

describe('what gets picked', () => {
  it('leaves chains out of the deck but keeps independents', () => {
    const { items } = parseAttractions(
      [el(1, { amenity: 'cafe', name: 'Caffè Nero', brand: 'Caffè Nero' }), el(2, { amenity: 'cafe', name: 'Small Batch Coffee' }), el(3, { amenity: 'pub', name: "Wetherspoon's" }), el(4, { amenity: 'pub', name: 'The Old Duke' })],
      'osm-x', 'Bristol',
    );
    expect(items.map((a) => a.name).sort()).toEqual(['Small Batch Coffee', 'The Old Duke']);
  });
  it('keeps a chain-named sight (only food and drink are filtered)', () => {
    const { items } = parseAttractions([el(5, { tourism: 'museum', name: 'Costa Museum' })], 'osm-x', 'Bristol');
    expect(items).toHaveLength(1);
  });
  it('adds local finds: bookshops, vintage and record shops, street art', () => {
    expect(classify({ shop: 'books', name: 'Mr B' })).toMatchObject({ key: 'bookshop', categories: ['shopping', 'art'] });
    expect(classify({ shop: 'vinyl', name: 'Spinning' })?.key).toBe('local-shop');
    expect(classify({ shop: 'second_hand', name: 'Retro' })?.key).toBe('local-shop');
    expect(classify({ shop: 'supermarket', name: 'Tesco' })).toBeUndefined();
    const q = sightsQuery({ lat: 51.45, lng: -2.58 }, 3500);
    expect(q).toContain('"shop"~"^(books|second_hand|antiques|vinyl|music|craft|art)$"');
    expect(q).toContain('artwork_type');
  });
  it('a Wikipedia link no longer outweighs everything else', () => {
    const museum = classify({ tourism: 'museum', name: 'M' })!;
    expect(notability({ wikipedia: 'en:M', wikidata: 'Q1' }, museum)).toBeLessThan(4);
    const book = classify({ shop: 'books', name: 'B' })!;
    expect(notability({ website: 'x', opening_hours: 'Mo-Su 10:00-18:00' }, book)).toBeGreaterThan(1.5);
  });
});

describe('local lean in ranking', () => {
  const ctx = { start: { lat: 0, lng: 0 }, walking: 'moderate', transport: 'walk', budget: 'medium', rainExpected: false } as const;
  const make = (tags: string[]): Attraction => ({ id: 'a', categories: ['art'], tags, cost: 1, indoor: true, location: { lat: 0, lng: 0 } }) as unknown as Attraction;
  it('gives lesser-known places a small bonus over famous ones', () => {
    const p = createProfile([]);
    const famous = scoreAttraction(p, make(['notable']), ctx);
    const local = scoreAttraction(p, make([]), ctx);
    expect(famous.localBoost).toBe(0);
    expect(local.localBoost).toBe(WEIGHTS.localLean);
    expect(local.total - famous.total).toBeCloseTo(WEIGHTS.localLean);
  });
});

describe('older saved and shipped cities', () => {
  it('hide chains by name when they are read', async () => {
    const asyncStorage = require('@react-native-async-storage/async-storage');
    await asyncStorage.clear();
    const bundle = {
      destination: { id: 'osm-r9', origin: 'osm' }, neighborhoods: { type: 'FeatureCollection', features: [] }, fetchedAt: new Date().toISOString(),
      attractions: [{ id: 'n', name: 'Caffè Nero', categories: ['food'] }, { id: 'c', name: 'Castle', categories: ['history'] }, { id: 'k', name: 'Local Kitchen', categories: ['food'] }],
    };
    await asyncStorage.setItem('travel-itinerary:v1:live:city:osm-r9', JSON.stringify(bundle));
    const got = await liveAttractionSource.getAttractions({ id: 'osm-r9', origin: 'osm' } as Destination);
    expect(got.map((a) => a.name)).toEqual(['Castle', 'Local Kitchen']);
  });
});
