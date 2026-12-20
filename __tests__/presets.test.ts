import { presetsQuery, type OsmElement } from '../src/data/sources/live/overpass';
import { isMetroStop, parsePresetPoints, rankAirports, rankStations, stationName } from '../src/data/sources/live/presets';

// Paris-like: the center, small metro stops right next to it, main stations 2-3 km out.
const C = { lat: 48.8589, lng: 2.32 };
let nextId = 1;
const node = (dLat: number, dLng: number, tags: Record<string, string>): OsmElement => ({ type: 'node', id: nextId++, lat: C.lat + dLat, lon: C.lng + dLng, tags });
const langs = (n: number) => Object.fromEntries(['de', 'es', 'it', 'ja', 'ko', 'ru', 'zh', 'ar', 'pt', 'nl', 'pl', 'fi'].slice(0, n).map((l) => [`name:${l}`, 'x']));
const metro = (dLat: number, dLng: number, name: string, extra: Record<string, string> = {}) =>
  node(dLat, dLng, { railway: 'station', station: 'subway', subway: 'yes', name, network: 'Métro de Paris', ...extra });

const ELEMENTS: OsmElement[] = [
  // Small metro stops a few hundred meters from the center.
  metro(0.001, 0.002, 'Tuileries'),
  metro(-0.002, 0.003, 'Solférino'),
  metro(0.003, -0.002, 'Concorde', { wikidata: 'Q1' }),
  // Gare du Nord: main line, RER and metro mapped as separate entries, about 3.5 km out.
  node(0.022, 0.035, { railway: 'station', name: 'Paris Gare du Nord', network: 'TGV;Eurostar', uic_ref: '8727100', wikidata: 'Q2', ...langs(8) }),
  node(0.0222, 0.0352, { railway: 'station', name: 'Paris Gare du Nord', network: 'RER' }),
  metro(0.0218, 0.0348, 'Gare du Nord', langs(2)),
  node(0.0225, 0.0345, { railway: 'station', name: 'Magenta', network: 'RER' }),
  // Saint-Lazare: main line plus metro.
  node(0.017, 0.005, { railway: 'station', name: 'Paris-Saint-Lazare', network: 'Transilien', uic_ref: '8738400', ...langs(12) }),
  metro(0.0172, 0.0052, 'Saint-Lazare', langs(3)),
  // A big metro interchange (no main line).
  metro(0.002, 0.026, 'Châtelet', { line: '1;4;7;11;14', ...langs(4) }),
  // A suburban halt: a railway station, but a small one.
  node(0.03, -0.04, { railway: 'station', name: 'La Garenne-Colombes', network: 'Transilien' }),
  // Not transport at all.
  node(0.005, 0.005, { railway: 'station', station: 'miniature', name: 'Jardin train' }),
  // Airports: the seaplane base is nearest, the big international ones farther.
  node(0.01, 0.01, { aeroway: 'aerodrome', iata: 'XSP', name: 'Seine Seaplane Base' }),
  node(0.18, 0.2, { aeroway: 'aerodrome', iata: 'CDG', icao: 'LFPG', aerodrome: 'international', name: 'Aéroport Paris-Charles de Gaulle', 'name:en': 'Charles de Gaulle Airport', wikidata: 'Q3', ...langs(12) }),
  node(-0.13, 0.04, { aeroway: 'aerodrome', iata: 'ORY', icao: 'LFPO', aerodrome: 'international', name: 'Aéroport de Paris-Orly', 'name:en': 'Orly Airport', ...langs(10) }),
  node(-0.05, -0.1, { aeroway: 'aerodrome', iata: 'XXX', 'aerodrome:type': 'private', name: 'Private strip' }),
  node(0.0, 0.01, { amenity: 'ferry_terminal', name: 'Bateaux pier' }),
  node(0.01, -0.01, { amenity: 'bus_station', name: 'Gare routière', ...langs(1) }),
];

describe('start points: main stations first', () => {
  it('ranks main stations and interchanges above the small stops next to the center', () => {
    const hubs = rankStations(ELEMENTS, C, 'Paris');
    const names = hubs.map((h) => h.main.t.name);
    expect(names.slice(0, 2)).toEqual(['Paris Gare du Nord', 'Paris-Saint-Lazare']);
    expect(names.indexOf('Châtelet')).toBeLessThan(names.indexOf('Tuileries'));
    expect(names.indexOf('La Garenne-Colombes')).toBeGreaterThan(names.indexOf('Châtelet'));
    expect(names).not.toContain('Jardin train');
  });

  it('treats the separate entries of one hub as one place, named after its main-line entry', () => {
    const nord = rankStations(ELEMENTS, C, 'Paris').find((h) => h.main.t.name === 'Paris Gare du Nord')!;
    expect(nord.members.map((m) => m.t.name).sort()).toEqual(['Gare du Nord', 'Magenta', 'Paris Gare du Nord', 'Paris Gare du Nord']);
    // Saint-Lazare's entries join it whatever order they come in.
    const reversed = rankStations([...ELEMENTS].reverse(), C, 'Paris');
    expect(reversed.slice(0, 2).map((h) => h.main.t.name)).toEqual(['Paris Gare du Nord', 'Paris-Saint-Lazare']);
  });

  it('lists the picker in order: center, main stations, airports, cruise, bus, ferry, then small stops', () => {
    const p = parsePresetPoints(ELEMENTS, 'paris', C, 'Paris');
    expect(p.map((x) => x.name)).toEqual([
      'Paris city center',
      'Paris Gare du Nord',
      'Paris-Saint-Lazare',
      'Châtelet',
      'Charles de Gaulle Airport (CDG)',
      'Orly Airport (ORY)',
      'Gare routière',
      'Bateaux pier',
      'Tuileries',
      'Solférino',
    ]);
    expect(p.find((x) => x.name.startsWith('Charles'))!.transferMinutesFromCenter).toBeGreaterThan(30);
    expect(new Set(p.map((x) => x.id)).size).toBe(p.length);
  });

  it('prefers international airports and leaves out seaplane bases and private strips', () => {
    const iata = rankAirports(ELEMENTS, C).map((a) => a.e.tags!.iata);
    expect(iata).toEqual(['CDG', 'ORY']);
  });

  it('tells metro stops from railway stations', () => {
    expect(isMetroStop({ railway: 'station', station: 'subway' })).toBe(true);
    expect(isMetroStop({ railway: 'station', subway: 'yes' })).toBe(true);
    expect(isMetroStop({ railway: 'station', subway: 'yes', train: 'yes' })).toBe(false);
    expect(isMetroStop({ railway: 'station', station: 'train' })).toBe(false);
  });

  it('names a station that is only called by the city name', () => {
    expect(stationName({ name: 'Roma Termini', 'name:en': 'Rome' }, 'Rome')).toBe('Roma Termini');
    expect(stationName({ name: '京都', 'name:en': 'Kyoto' }, 'Kyoto')).toBe('Kyoto Station');
    expect(stationName({ name: 'Wien Hauptbahnhof', 'name:en': 'Vienna Central Station' }, 'Vienna')).toBe('Vienna Central Station');
  });

  it('asks for each kind with its own cap, so metro stops cannot crowd out the airport', () => {
    const q = presetsQuery(C, 3500);
    expect(q.match(/out tags center \d+;/g)).toHaveLength(5);
    expect(q).toContain('"station"!~"^(subway|light_rail|monorail|tram|funicular|miniature)$"');
  });
});
