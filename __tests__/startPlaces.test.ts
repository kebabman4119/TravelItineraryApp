import { buildMapHtml, MAP_PICK_TYPE } from '../src/core/mapHtml';
import { compassWord, describeStartPlace, startMapData, startPlaceLine } from '../src/core/startPlaces';
import { SEED_DESTINATIONS, SEED_FILES } from '../src/data/seed';

const lisbon = SEED_DESTINATIONS.destinations.find((d) => d.id === 'lisbon')!;
const areas = SEED_FILES.lisbon.neighborhoods.features;
const byKind = (k: string) => lisbon.presetPoints.find((p) => p.kind === k)!;

describe('start place descriptions', () => {
  it('names the compass direction', () => {
    expect(compassWord({ lat: 0, lng: 0 }, { lat: 1, lng: 0 })).toBe('north');
    expect(compassWord({ lat: 0, lng: 0 }, { lat: -1, lng: -1 })).toBe('southwest');
  });

  it('says what each place is, where it is and how far from the center', () => {
    for (const p of lisbon.presetPoints) {
      const info = describeStartPlace(p, lisbon, areas);
      const line = startPlaceLine(info);
      if (p.kind === 'city-center') expect(info.where).toMatch(/middle of Lisbon/);
      else expect(info.where).toMatch(/(m|km) (north|south|east|west|northeast|northwest|southeast|southwest) of the center, about \d+ min|Right in the center/);
      expect(line.length).toBeGreaterThan(10);
    }
    const airport = describeStartPlace(byKind('airport'), lisbon, areas);
    expect(airport.kind).toBe('Airport');
    expect(airport.where).toMatch(/km north.* by train, bus or taxi/);
  });

  it('names the neighborhood when the point is inside one', () => {
    const inside = lisbon.presetPoints.map((p) => describeStartPlace(p, lisbon, areas).area).filter(Boolean);
    expect(inside.length).toBeGreaterThan(0);
  });

  it('calls a searched address "Your address"', () => {
    const p = { id: 'custom-start', name: 'Rua Augusta 1', kind: 'landmark' as const, location: { lat: 38.71, lng: -9.137 } };
    expect(describeStartPlace(p, lisbon, areas, true).kind).toBe('Your address');
  });
});

describe('start picker map', () => {
  it('shows every option, nothing chosen yet', () => {
    const d = startMapData(lisbon.presetPoints, undefined, lisbon, areas);
    expect(d.points).toHaveLength(lisbon.presetPoints.length);
    expect(d.points.every((p) => p.kind === 'option' && p.id && p.detail)).toBe(true);
    expect(d.focus).toHaveLength(lisbon.presetPoints.length);
    expect(d.hideLegend).toBe(true);
  });

  it('marks the chosen place and frames it with the center', () => {
    const station = byKind('train-station');
    const d = startMapData(lisbon.presetPoints, station.id, lisbon, areas);
    const start = d.points.find((p) => p.kind === 'start')!;
    expect(start.id).toBe(station.id);
    expect(start.tag).toBe(true);
    expect(d.points.filter((p) => p.kind === 'option')).toHaveLength(lisbon.presetPoints.length - 1);
    expect(d.focus).toContainEqual(station.location);
    const home = d.neighborhoods.features.filter((f) => f.properties.onRoute);
    expect(home.length).toBeLessThanOrEqual(1);
  });

  it('the map page sends taps on place pins back to the app', () => {
    const html = buildMapHtml(startMapData(lisbon.presetPoints, undefined, lisbon, areas), { styleUrl: 'https://example.test/style.json' });
    expect(html).toContain(JSON.stringify(MAP_PICK_TYPE));
    expect(html).toContain('hideLegend');
  });
});
