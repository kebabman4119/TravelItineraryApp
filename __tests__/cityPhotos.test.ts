import { cityOfTheDay, cityPhoto } from '../src/data/cityPhotos';
import { PREBUILT } from '../src/data/prebuilt';

describe('city photos', () => {
  it('has a credited photo for every ready city and both sample cities', () => {
    for (const name of [...PREBUILT.map((p) => p.city.name), 'Lisbon', 'Key West']) {
      const p = cityPhoto(name);
      expect(p).toBeDefined();
      expect(p!.credit).toMatch(/^Photo: .+ · (CC|Public)/);
      expect(p!.page).toMatch(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
    }
  });
  it('builds Wikimedia thumbnail links from the file hash', () => {
    expect(cityPhoto('Lisbon', 500)!.uri).toBe(
      'https://upload.wikimedia.org/wikipedia/commons/thumb/4/41/Lisbon_(36831596786)_(cropped).jpg/500px-Lisbon_(36831596786)_(cropped).jpg',
    );
    expect(cityPhoto('Montréal')).toEqual(cityPhoto('Montreal'));
    expect(cityPhoto('Atlantis')).toBeUndefined();
  });
  it('picks a city of the day', () => {
    expect(cityOfTheDay('2026-12-20').photo.uri).toMatch(/^https:/);
  });
});
