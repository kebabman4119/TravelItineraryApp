/**
 * Plain-language context for the "Starting from" places, for someone who has never
 * been to the city: what kind of place it is, which neighborhood it sits in, and
 * how far it is from the center (with a compass direction and a rough travel time).
 * Pure: no network, no React Native.
 */
import { haversineMeters, pointInArea } from './geo';
import { neighborhoodLayer, type MapData, type MapPoint } from './mapHtml';
import { ROUTING } from './routing';
import type { Destination, LatLng, NeighborhoodFeature, PresetPoint, PresetPointKind } from './types';

export const START_KIND: Record<PresetPointKind, { word: string; icon: string; glyph: string }> = {
  airport: { word: 'Airport', icon: 'plane', glyph: '✈' },
  'cruise-terminal': { word: 'Cruise terminal', icon: 'ship', glyph: '⚓' },
  'ferry-terminal': { word: 'Ferry terminal', icon: 'ship', glyph: '⛴' },
  'train-station': { word: 'Train station', icon: 'train-front', glyph: '🚆' },
  'bus-station': { word: 'Bus station', icon: 'bus', glyph: '🚌' },
  'city-center': { word: 'City center', icon: 'compass', glyph: '★' },
  landmark: { word: 'Place', icon: 'map-pin', glyph: '📍' },
};

const DIRS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];

/** "northeast", from a to b (8-point compass). */
export function compassWord(a: LatLng, b: LatLng): string {
  const dx = (b.lng - a.lng) * Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180));
  const dy = b.lat - a.lat;
  const deg = (Math.atan2(dx, dy) * 180) / Math.PI;
  return DIRS[Math.round(((deg + 360) % 360) / 45) % 8];
}

/** Where the city's center is: its "City center" preset, else the destination's center. */
export function cityCenterOf(destination: Pick<Destination, 'center' | 'presetPoints'>): LatLng {
  return destination.presetPoints.find((p) => p.kind === 'city-center')?.location ?? destination.center;
}

/** The neighborhood a point sits in, if any is known. */
export function neighborhoodAt(p: LatLng, areas: NeighborhoodFeature[]): string | undefined {
  return areas.find((f) => pointInArea(p, f.geometry))?.properties.name;
}

function distanceWords(m: number): string {
  if (m < 950) return `${Math.max(100, Math.round(m / 100) * 100)} m`;
  const km = m / 1000;
  return `${km < 10 ? km.toFixed(1).replace(/\.0$/, '') : Math.round(km)} km`;
}

/** Rough door-to-door time from the center: a walk if close, else transit/taxi. Always "about". */
function travelWords(m: number, p: PresetPoint): string {
  const walkMin = Math.round(((m / 1000) * ROUTING.detourFactor * 60) / ROUTING.walkKmh);
  if (walkMin <= 30) return `about ${Math.max(5, Math.round(walkMin / 5) * 5)} min on foot`;
  const ride = p.transferMinutesFromCenter ?? Math.round(ROUTING.transitOverheadMin + ((m / 1000) * ROUTING.detourFactor * 60) / ROUTING.transitKmh);
  return `about ${Math.round(ride / 5) * 5} min by train, bus or taxi`;
}

export interface StartPlaceInfo {
  /** "Train station", "Airport", "Your address". */
  kind: string;
  /** Neighborhood name, when the point sits inside a known one. */
  area?: string;
  /** "1.4 km northeast of the center, about 20 min on foot", or "Right in the center". */
  where: string;
}

/** What to tell a first-time visitor about one start option. */
export function describeStartPlace(
  p: PresetPoint,
  destination: Pick<Destination, 'center' | 'presetPoints' | 'name'>,
  areas: NeighborhoodFeature[] = [],
  custom = false,
): StartPlaceInfo {
  const center = cityCenterOf(destination);
  const m = haversineMeters(center, p.location);
  const kind = custom ? 'Your address' : START_KIND[p.kind].word;
  const area = neighborhoodAt(p.location, areas);
  const where =
    p.kind === 'city-center' && !custom
      ? `The middle of ${destination.name}, a natural place to begin`
      : m < 250
        ? `Right in the center of ${destination.name}`
        : `${distanceWords(m)} ${compassWord(center, p.location)} of the center, ${travelWords(m, p)}`;
  return { kind, area, where };
}

/** One line: "Train station in Baixa · 1.4 km northeast of the center, about 20 min on foot". */
export function startPlaceLine(info: StartPlaceInfo): string {
  return `${info.kind}${info.area ? ` in ${info.area}` : ''} · ${info.where}`;
}

/**
 * The picker map: every start option as a small pin, the chosen one as a large "S" pin with its
 * name, framed together with the city center so a first-time visitor sees where it sits. Its
 * neighborhood is drawn stronger and labelled. With nothing chosen, all options are framed.
 */
export function startMapData(
  choices: PresetPoint[],
  selectedId: string | undefined,
  destination: Pick<Destination, 'center' | 'presetPoints' | 'name'>,
  areas: NeighborhoodFeature[],
  isCustom: (p: PresetPoint) => boolean = () => false,
): MapData {
  const chosen = choices.find((p) => p.id === selectedId);
  const detail = (p: PresetPoint) => startPlaceLine(describeStartPlace(p, destination, areas, isCustom(p)));
  const options: MapPoint[] = choices
    .filter((p) => p !== chosen)
    .map((p) => ({ id: p.id, label: isCustom(p) ? '📍' : START_KIND[p.kind].glyph, name: p.name, detail: detail(p), location: p.location, kind: 'option' }));
  const points = chosen
    ? [...options, { id: chosen.id, label: 'S', name: chosen.name, detail: detail(chosen), location: chosen.location, kind: 'start' as const, tag: true }]
    : options;
  const onRoute = new Set<string>();
  const home = chosen && areas.find((f) => pointInArea(chosen.location, f.geometry));
  if (home) onRoute.add(home.properties.id);
  const center = cityCenterOf(destination);
  return {
    points,
    legs: [],
    neighborhoods: neighborhoodLayer(areas, onRoute),
    focus: chosen ? (haversineMeters(center, chosen.location) < 250 ? [chosen.location] : [chosen.location, center]) : choices.map((p) => p.location),
    hideLegend: true,
  };
}
