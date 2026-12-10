import { haversineMeters, pointInArea } from '../src/core/geo';
import type { Destination, NeighborhoodCollection } from '../src/core/types';
import { SEED_DESTINATIONS, SEED_FILES } from '../src/data/seed';
import { loadDestinationData } from '../src/data/sources';
import {
  SAMPLE_DATA_MARKER,
  validateAttractions,
  validateDestination,
  validateNeighborhoods,
} from '../src/data/validateSeed';

const destinations = SEED_DESTINATIONS.destinations;

describe('seed registry', () => {
  it('has exactly the destinations listed in destinations.json', () => {
    expect(Object.keys(SEED_FILES).sort()).toEqual(destinations.map((d) => d.id).sort());
  });

  it('includes one historic city and one beach town', () => {
    expect(destinations.map((d) => d.kind).sort()).toEqual(['beach-town', 'historic-city']);
  });

  it('is clearly labelled as sample data', () => {
    expect(SEED_DESTINATIONS.notice).toContain(SAMPLE_DATA_MARKER);
    for (const d of destinations) expect(d.sampleData).toBe(true);
  });
});

describe.each(destinations.map((d) => [d.id, d] as [string, Destination]))('%s', (id, destination) => {
  const { attractions: file, neighborhoods } = SEED_FILES[id];
  const attractions = file.attractions;

  it('destination record is valid', () => {
    expect(validateDestination(destination)).toEqual([]);
  });

  it('files are labelled SAMPLE DATA TO VERIFY', () => {
    expect(file.sampleData).toBe(true);
    expect(file.notice).toContain(SAMPLE_DATA_MARKER);
    expect(neighborhoods.metadata.sampleData).toBe(true);
    expect(neighborhoods.metadata.notice).toContain(SAMPLE_DATA_MARKER);
  });

  it('has about 25 attractions and 4-6 neighborhoods', () => {
    expect(attractions.length).toBeGreaterThanOrEqual(22);
    expect(attractions.length).toBeLessThanOrEqual(32);
    expect(neighborhoods.features.length).toBeGreaterThanOrEqual(4);
    expect(neighborhoods.features.length).toBeLessThanOrEqual(6);
  });

  it('attractions pass validation', () => {
    expect(validateAttractions(destination, attractions, neighborhoods)).toEqual([]);
  });

  it('neighborhoods pass validation (cited sources, closed rings, disclaimer)', () => {
    expect(validateNeighborhoods(destination, neighborhoods)).toEqual([]);
  });

  it('offers a mix: meal stops, indoor options, free options, several categories', () => {
    expect(attractions.some((a) => a.mealStop)).toBe(true);
    expect(attractions.filter((a) => a.indoor).length).toBeGreaterThanOrEqual(5);
    expect(attractions.some((a) => a.cost === 0)).toBe(true);
    const cats = new Set(attractions.flatMap((a) => a.categories));
    expect(cats.size).toBeGreaterThanOrEqual(8);
  });

  it('keeps most attractions within a long walk of the center', () => {
    const near = attractions.filter((a) => haversineMeters(destination.center, a.location) < 4000);
    expect(near.length / attractions.length).toBeGreaterThan(0.75);
  });

  it('loads through the source layer', async () => {
    const data = await loadDestinationData(id);
    expect(data.destination.id).toBe(id);
    expect(data.attractions).toHaveLength(attractions.length);
    expect(data.neighborhoods.features).toHaveLength(neighborhoods.features.length);
  });
});

describe('validators catch bad data', () => {
  const destination = destinations.find((d) => d.id === 'lisbon')!;
  const { attractions, neighborhoods } = SEED_FILES.lisbon;
  const good = attractions.attractions[0];

  it('flags an attraction outside its neighborhood polygon', () => {
    const moved = { ...good, location: { lat: 38.75, lng: -9.15 } };
    const errors = validateAttractions(destination, [moved], neighborhoods);
    expect(errors.join('\n')).toMatch(/not inside its neighborhood polygon/);
  });

  it('flags bad visit durations and hours', () => {
    const bad = {
      ...good,
      visitMinutes: { typical: 10, min: 20, max: 30 },
      hours: { weekly: { mon: [{ open: '9am', close: '17:00' }] } },
    };
    const errors = validateAttractions(destination, [bad], neighborhoods).join('\n');
    expect(errors).toMatch(/visitMinutes/);
    expect(errors).toMatch(/bad time range/);
  });

  it('flags a caution level that contradicts the visitor status', () => {
    const f = neighborhoods.features[0];
    const bad: NeighborhoodCollection = {
      ...neighborhoods,
      features: [{ ...f, properties: { ...f.properties, visitorStatus: 'avoid', cautionLevel: 'low' } }],
    };
    expect(validateNeighborhoods(destination, bad).join('\n')).toMatch(/cautionLevel "high"/);
  });

  it('flags a neighborhood status with no sources or demographic wording', () => {
    const f = neighborhoods.features[0];
    const bad: NeighborhoodCollection = {
      ...neighborhoods,
      features: [
        {
          ...f,
          properties: { ...f.properties, statusSources: [], statusNote: 'Avoid: mostly immigrant area' },
        },
      ],
    };
    const errors = validateNeighborhoods(destination, bad).join('\n');
    expect(errors).toMatch(/at least one cited statusSource/);
    expect(errors).toMatch(/demographics/);
  });
});

describe('geo helpers', () => {
  it('haversine matches a known distance (Belém Tower to Praça do Comércio ≈ 6.9 km)', () => {
    const d = haversineMeters({ lat: 38.6916, lng: -9.216 }, { lat: 38.7075, lng: -9.1364 });
    expect(d).toBeGreaterThan(6800);
    expect(d).toBeLessThan(7200);
  });

  it('pointInArea respects holes', () => {
    const square = {
      type: 'Polygon' as const,
      coordinates: [
        [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]] as [number, number][],
        [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]] as [number, number][],
      ],
    };
    expect(pointInArea({ lat: 2, lng: 2 }, square)).toBe(true);
    expect(pointInArea({ lat: 5, lng: 5 }, square)).toBe(false);
    expect(pointInArea({ lat: 11, lng: 5 }, square)).toBe(false);
  });
});
