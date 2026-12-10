/**
 * Hits the real services (Nominatim, Overpass, Wikipedia, Open-Meteo). Not part
 * of `npm test`; run it with `npm run test:network` when you have a connection.
 */
import { prepareLiveCity } from '../src/data/sources/live/liveCity';
import { searchCities } from '../src/data/sources/live/nominatim';

jest.setTimeout(180_000);

it('finds Porto and loads its places, neighborhoods and descriptions', async () => {
  const [porto] = await searchCities('Porto, Portugal');
  expect(porto.name).toMatch(/Porto/);
  const steps: string[] = [];
  const b = await prepareLiveCity(porto, (s) => steps.push(s), true);
  const withPhoto = b.attractions.filter((a) => a.photoUrl).length;
  const withWiki = b.attractions.filter((a) => !a.description.includes('Listed on OpenStreetMap')).length;
  const knownHours = b.attractions.filter((a) => !a.hours.unknown).length;
  const cats = [...new Set(b.attractions.map((a) => a.categories[0]))];
  // eslint-disable-next-line no-console
  console.log(
    JSON.stringify(
      {
        timeZone: b.destination.timeZone,
        attractions: b.attractions.length,
        withWikipediaText: withWiki,
        withPhoto,
        knownHours,
        categories: cats,
        presets: b.destination.presetPoints.map((p) => `${p.kind}: ${p.name}`),
        neighborhoods: b.neighborhoods.features.map((f) => f.properties.name),
        sample: b.attractions.slice(0, 5).map((a) => `${a.name} — ${a.description.slice(0, 80)}`),
        bytes: JSON.stringify(b).length,
      },
      null,
      2,
    ),
  );
  expect(b.destination.timeZone).toBe('Europe/Lisbon');
  expect(b.attractions.length).toBeGreaterThanOrEqual(20);
  expect(withWiki).toBeGreaterThan(5);
});
