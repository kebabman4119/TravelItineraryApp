import { chooseCenter, parseWikidataCoord, wikidataCoordUrl } from '../src/core/cityCenter';
import { parseSearch } from '../src/data/sources/live/nominatim';

const bbox: [number, number, number, number] = [-2.7, 51.3, -2.5, 51.5];
describe('cityCenter', () => {
  it('builds a URL for P625', () => {
    expect(wikidataCoordUrl('Q23154')).toContain('Q23154');
    expect(wikidataCoordUrl('Q23154')).toContain('P625');
  });
  it('parses a coordinate claim', () => {
    const json = { claims: { P625: [{ mainsnak: { datavalue: { value: { latitude: 51.45, longitude: -2.58 } } } }] } };
    expect(parseWikidataCoord(json)).toEqual({ lat: 51.45, lng: -2.58 });
    expect(parseWikidataCoord({})).toBeUndefined();
  });
  it('uses the Wikidata point only when inside bbox and near', () => {
    const search = { lat: 51.443, lng: -2.5817 };
    expect(chooseCenter(search, bbox, { lat: 51.4545, lng: -2.5879 })).toEqual({ lat: 51.4545, lng: -2.5879 });
    expect(chooseCenter(search, bbox, { lat: 52.5, lng: -2.5 })).toEqual(search);
    expect(chooseCenter(search, bbox, undefined)).toEqual(search);
    const wide: [number, number, number, number] = [-5, 50, 0, 53];
    expect(chooseCenter(search, wide, { lat: 52.9, lng: -2.5 })).toEqual(search);
  });
  it('parseSearch carries the wikidata id', () => {
    const r = parseSearch([{ place_id: 1, osm_type: 'relation', osm_id: 1, lat: '51.44', lon: '-2.58', display_name: 'Bristol, UK', name: 'Bristol', boundingbox: ['51.3', '51.5', '-2.7', '-2.5'], extratags: { wikidata: 'Q23154' }, address: { country: 'United Kingdom' } }] as never);
    expect(r[0]?.wikidata).toBe('Q23154');
  });
});
