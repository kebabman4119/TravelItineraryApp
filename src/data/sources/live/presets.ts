/**
 * Start and return points for a live city: the city center, its main stations,
 * airports, cruise and ferry terminals and the bus station. Pure: OSM elements in,
 * a ranked list out. Big hubs come first: a city's main rail station or a metro
 * interchange is listed before the small stop round the corner.
 *
 * OSM has no "this station is big" tag, so size is read from what mappers add to
 * important places: several station entries for one hub (main line, metro, RER at
 * Gare du Nord), the number of languages the name is written in, a national rail
 * id, and words like Hauptbahnhof or Central in the name.
 */
import { haversineMeters } from '../../../core/geo';
import { cityCenterName, properName } from '../../../core/properName';
import type { LatLng, PresetPoint } from '../../../core/types';
import type { OsmElement } from './overpass';

type Tags = Record<string, string>;

const at = (e: OsmElement): LatLng | undefined =>
  e.lat != null && e.lon != null ? { lat: e.lat, lng: e.lon } : e.center ? { lat: e.center.lat, lng: e.center.lon } : undefined;

/** How many languages the name is written in: famous places get many. */
export function nameLanguages(t: Tags): number {
  return Object.keys(t).filter((k) => /^name:[a-z]{2,3}(-[A-Za-z]+)?$/.test(k)).length;
}

const METRO = /^(subway|light_rail|monorail|tram|funicular)$/;
/** A metro, light rail or tram stop rather than a railway station. */
export function isMetroStop(t: Tags): boolean {
  if (METRO.test(t.station ?? '')) return true;
  return (t.subway === 'yes' || t.light_rail === 'yes' || t.tram === 'yes') && t.train !== 'yes';
}

const NOT_TRANSPORT = (t: Tags) => t.station === 'miniature' || t.usage === 'tourism' || !!t['railway:preserved'] || t.disused === 'yes' || t.abandoned === 'yes';

/** Words that mark a city's main station in many languages. */
const HUB_WORD = /\b(hauptbahnhof|hbf|central|centrale|centraal|termini|terminus|union station|grand central|penn station|hlavni nadrazi|gare)\b/;
/** Words too common to say two station entries are the same hub. */
const COMMON = new Set(['gare', 'station', 'estacion', 'estacao', 'stazione', 'bahnhof', 'street', 'road', 'avenue', 'square', 'place', 'plaza', 'saint', 'sankt', 'santa', 'with', 'line', 'metro', 'subway', 'surface', 'banlieue']);

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const words = (name: string, city: string) => {
  const skip = new Set(fold(city).split(/[^a-z]+/));
  return new Set(fold(name).split(/[^a-z]+/).filter((w) => w.length >= 4 && !COMMON.has(w) && !skip.has(w)));
};
const label = (t: Tags) => properName(t['name:en'] ?? t.name);
const km = (center: LatLng, p: LatLng) => haversineMeters(center, p) / 1000;

interface Station {
  e: OsmElement;
  t: Tags;
  p: LatLng;
  words: Set<string>;
}

export interface Hub {
  /** The entry the hub is named after: a railway station over its metro entrances. */
  main: Station;
  members: Station[];
  score: number;
}

/**
 * Station entries that are one place: mapped separately per line or level (Paris
 * Gare du Nord has a main-line, an RER and a metro entry), close and sharing a name
 * word. Grouped transitively, so the order entries come in doesn't matter.
 */
function groupHubs(stations: Station[]): Station[][] {
  const parent = stations.map((_, i) => i);
  const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i])));
  for (let i = 0; i < stations.length; i++)
    for (let j = i + 1; j < stations.length; j++) {
      const d = haversineMeters(stations[i].p, stations[j].p);
      if (d <= 120 || (d <= 450 && [...stations[i].words].some((w) => stations[j].words.has(w)))) parent[root(i)] = root(j);
    }
  const groups = new Map<number, Station[]>();
  stations.forEach((s, i) => groups.set(root(i), [...(groups.get(root(i)) ?? []), s]));
  return [...groups.values()];
}

const mode = (t: Tags) => (isMetroStop(t) ? (METRO.test(t.station ?? '') ? t.station : 'metro') : 'rail');
const split = (v?: string) => (v ?? '').split(/[;,]/).map((x) => x.trim()).filter(Boolean);

function hubScore(members: Station[], center: LatLng): { score: number; main: Station } {
  const rail = members.filter((m) => !isMetroStop(m.t));
  const main = [...(rail.length ? rail : members)].sort((a, b) => nameLanguages(b.t) - nameLanguages(a.t) || Object.keys(b.t).length - Object.keys(a.t).length)[0];
  const langs = Math.max(...members.map((m) => nameLanguages(m.t)));
  // Services: each network (or operator) per mode. Penn Station: Amtrak, NJ Transit, LIRR.
  const services = new Set(members.flatMap((m) => (split(m.t.network).length ? split(m.t.network) : split(m.t.operator).length ? split(m.t.operator) : ['?']).map((n) => `${mode(m.t)}:${n}`)));
  // Metro lines: separate station entries for each line (Fulton Street has four), or a list of lines.
  const metroEntries = new Set(members.filter((m) => isMetroStop(m.t)).map((m) => m.t['railway:ref'] ?? m.t.wikidata ?? m.t.name)).size;
  const lines = Math.max(metroEntries, ...members.map((m) => split(m.t.line ?? m.t.route_ref).length));
  const national = rail.some((m) => Object.keys(m.t).some((k) => k === 'uic_ref' || k === 'railway:ref' || /^ref:.*uic/.test(k)));
  const hubWord = members.some((m) => HUB_WORD.test(fold(`${m.t.name ?? ''} ${m.t['name:en'] ?? ''} ${m.t.official_name ?? ''}`)));
  const score =
    (rail.length ? 4 : 0) + // a railway station beats a metro stop
    Math.min(services.size - 1, 3) * 1.5 + // several networks meet: an interchange
    Math.min(lines, 6) * 0.5 +
    Math.min(langs, 32) / 4 + // famous places have their name written in many languages
    (national ? 1 : 0) +
    (hubWord ? 2 : 0) +
    (members.some((m) => m.t.wikidata) ? 1 : 0) -
    km(center, main.p) * 0.3; // farther out is less handy to start from
  return { score, main };
}

/**
 * A station's name for the picker. An English name that is just the city ("Rome"
 * for Roma Termini, "Kyoto" for 京都) reads as the city, not the station: use the
 * local name when it says more, else add "Station".
 */
export function stationName(t: Tags, cityName: string): string {
  const en = t['name:en'];
  if (!en || fold(en) !== fold(cityName)) return label(t);
  if (t.name && fold(t.name) !== fold(en) && /^[\p{Script=Latin}\p{N}\p{P}\s]+$/u.test(t.name)) return properName(t.name);
  return `${properName(en)} Station`;
}

/** Pure: railway and metro stations grouped into hubs, biggest first. */
export function rankStations(elements: OsmElement[], center: LatLng, cityName: string): Hub[] {
  const stations: Station[] = [];
  for (const e of elements) {
    const t = e.tags ?? {};
    const p = at(e);
    if (t.railway !== 'station' || !t.name || !p || NOT_TRANSPORT(t)) continue;
    stations.push({ e, t, p, words: words(`${t.name} ${t['name:en'] ?? ''}`, cityName) });
  }
  return groupHubs(stations)
    .map((members) => ({ members, ...hubScore(members, center) }))
    .sort((a, b) => b.score - a.score || label(a.main.t).localeCompare(label(b.main.t)));
}

const SMALL_AIRFIELD = /seaplane|heliport|water aerodrome|flight cent(er|re)|skyport|gliding|aero ?club/i;

/** Pure: airports with scheduled flights first; seaplane bases and private strips left out. */
export function rankAirports(elements: OsmElement[], center: LatLng): { e: OsmElement; p: LatLng; score: number }[] {
  return elements
    .map((e) => ({ e, t: e.tags ?? {}, p: at(e) }))
    .filter(({ t, p }) => t.aeroway === 'aerodrome' && !!t.iata && !!p)
    .filter(({ t }) => !/^(private|military|airfield|gliding)$/.test(t['aerodrome:type'] ?? t.aerodrome ?? '') && !t.military && !SMALL_AIRFIELD.test(`${t.name ?? ''} ${t['name:en'] ?? ''}`))
    .map(({ e, t, p }) => ({
      e,
      p: p!,
      score:
        (/international/.test(`${t.aerodrome ?? ''} ${t['aerodrome:type'] ?? ''}`) ? 4 : 0) +
        (t.icao ? 1 : 0) +
        Math.min(nameLanguages(t), 30) / 5 +
        (t.wikidata ? 1 : 0) -
        km(center, p!) * 0.05,
    }))
    .sort((a, b) => b.score - a.score);
}

const transfer = (center: LatLng, p: LatLng) => {
  const d = haversineMeters(center, p);
  return d > 5000 ? Math.round(10 + d / 1000 / 0.5) : undefined;
};

/** How many of each the picker offers. */
export const PRESET_LIMITS = { mainStations: 3, airports: 2, ferries: 2, busStations: 1, nearbyStops: 2 };

/**
 * Pure: the start/return choices in the order the picker shows them: city center,
 * main stations, airports, cruise terminals, the bus station, ferry piers, then a
 * couple of smaller stops near the center.
 */
export function parsePresetPoints(elements: OsmElement[], destinationId: string, center: LatLng, cityName: string): PresetPoint[] {
  const out: PresetPoint[] = [{ id: `${destinationId}:center`, name: cityCenterName(cityName), kind: 'city-center', location: center }];
  const names = new Set<string>([out[0].name]);
  const push = (e: OsmElement, p: LatLng, kind: PresetPoint['kind'], name: string) => {
    if (!name || names.has(name)) return false;
    names.add(name);
    out.push({ id: `${destinationId}:${e.type[0]}${e.id}`, name, kind, location: p, transferMinutesFromCenter: transfer(center, p) });
    return true;
  };

  const hubs = rankStations(elements, center, cityName);
  const main = hubs.slice(0, PRESET_LIMITS.mainStations);
  for (const h of main) push(h.main.e, h.main.p, 'train-station', stationName(h.main.t, cityName));

  let n = 0;
  for (const a of rankAirports(elements, center)) {
    if (n >= PRESET_LIMITS.airports) break;
    const t = a.e.tags!;
    if (push(a.e, a.p, 'airport', `${properName(t['name:en'] ?? t.name ?? 'Airport')} (${t.iata})`)) n++;
  }

  // Ferries: famous terminals first (more languages, a Wikidata entry), then the nearest.
  const ferries = elements
    .filter((e) => e.tags?.amenity === 'ferry_terminal' && label(e.tags) && at(e))
    .map((e) => ({ e, p: at(e)!, cruise: /cruise/i.test(e.tags!.name ?? '') }))
    .sort((a, b) => Number(b.cruise) - Number(a.cruise) || nameLanguages(b.e.tags!) - nameLanguages(a.e.tags!) || Number(!!b.e.tags!.wikidata) - Number(!!a.e.tags!.wikidata) || km(center, a.p) - km(center, b.p))
    .slice(0, PRESET_LIMITS.ferries);
  for (const f of ferries.filter((f) => f.cruise)) push(f.e, f.p, 'cruise-terminal', label(f.e.tags!));

  const bus = elements
    .filter((e) => e.tags?.amenity === 'bus_station' && label(e.tags) && at(e))
    .map((e) => ({ e, p: at(e)! }))
    .sort((a, b) => nameLanguages(b.e.tags!) - nameLanguages(a.e.tags!) || Number(!!b.e.tags!.wikidata) - Number(!!a.e.tags!.wikidata) || km(center, a.p) - km(center, b.p))
    .slice(0, PRESET_LIMITS.busStations);
  for (const b of bus) push(b.e, b.p, 'bus-station', label(b.e.tags!));

  for (const f of ferries.filter((f) => !f.cruise)) push(f.e, f.p, 'ferry-terminal', label(f.e.tags!));

  // A couple of smaller stops close to the center, last.
  const nearby = hubs
    .slice(PRESET_LIMITS.mainStations)
    .sort((a, b) => km(center, a.main.p) - km(center, b.main.p))
    .slice(0, PRESET_LIMITS.nearbyStops);
  for (const h of nearby) push(h.main.e, h.main.p, 'train-station', stationName(h.main.t, cityName));
  return out;
}
