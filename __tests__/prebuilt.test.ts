
jest.mock('../src/data/prebuilt', () => {
  const c = {
    id: 'osm-r1', osmRef: 'relation/1', name: 'Testville', country: 'Nowhere', label: 'Testville, Nowhere',
    center: { lat: 1, lng: 1 }, bbox: [0, 0, 2, 2], placeType: 'city',
  };
  const b = {
    destination: { id: 'osm-r1', name: 'Testville', origin: 'osm' },
    attractions: [],
    neighborhoods: { type: 'FeatureCollection', features: [] },
    fetchedAt: new Date().toISOString(),
  };
  return { PREBUILT: [{ city: c, load: () => b }] };
});
jest.mock('../src/data/sources/live/overpass', () => ({
  ...jest.requireActual('../src/data/sources/live/overpass'),
  runOverpass: jest.fn(() => Promise.reject(new Error('servers down'))),
}));

import { PREBUILT } from '../src/data/prebuilt';
import { loadSavedCity, prepareLiveCity } from '../src/data/sources/live/liveCity';

beforeEach(() => require('@react-native-async-storage/async-storage').clear());

it('loads a shipped city without touching the network and saves it on the device', async () => {
  const b = await prepareLiveCity(PREBUILT[0].city);
  expect(b.destination.name).toBe('Testville');
  expect((await loadSavedCity('osm-r1'))?.destination.id).toBe('osm-r1');
});

it('falls back to the shipped copy when a forced refresh fails', async () => {
  await expect(prepareLiveCity(PREBUILT[0].city, () => {}, true)).resolves.toMatchObject({ destination: { name: 'Testville' } });
});
