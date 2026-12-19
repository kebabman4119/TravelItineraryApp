/**
 * "Open in Google Maps": keyless directions links (Google Maps URLs API,
 * https://developers.google.com/maps/documentation/urls/get-started).
 * One link can carry an origin, a destination and up to 9 waypoints, so long
 * days are split into several links, each starting where the last one ended.
 */
import { endPointOf } from './endPoint';
import type { Attraction, Itinerary, LatLng, LegMode } from './types';

export const MAX_WAYPOINTS = 9;

export interface MapsLink {
  url: string;
  /** e.g. "Stops 1–9" */
  label: string;
}

const ll = (p: LatLng) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;

export function directionsUrl(points: LatLng[], mode: 'walking' | 'transit' = 'walking'): string {
  const [origin, ...rest] = points;
  const destination = rest[rest.length - 1] ?? origin;
  const waypoints = rest.slice(0, -1);
  const q = new URLSearchParams({ api: '1', origin: ll(origin), destination: ll(destination), travelmode: mode });
  if (waypoints.length) q.set('waypoints', waypoints.map(ll).join('|'));
  return `https://www.google.com/maps/dir/?${q.toString()}`;
}

export function googleMapsLinks(plan: Itinerary, byId: Map<string, Attraction>): MapsLink[] {
  const s = plan.settings;
  const stops = plan.stops.map((st) => byId.get(st.attractionId)).filter((a): a is Attraction => !!a);
  if (!stops.length) return [];
  const points: LatLng[] = [s.startPoint, ...stops.map((a) => a.location)];
  const end = endPointOf(s);
  if (plan.returnLeg && end) points.push(end.location);
  const anyRide = [...plan.stops.map((st) => st.legIn.mode), plan.returnLeg?.mode].some(
    (m: LegMode | undefined) => m && m !== 'walk',
  );
  const mode = anyRide ? 'transit' : 'walking';

  // Each chunk: 1 origin + up to 9 waypoints + 1 destination = 11 points, overlapping by one.
  const per = MAX_WAYPOINTS + 2;
  const links: MapsLink[] = [];
  for (let i = 0; i < points.length - 1; i += per - 1) {
    const chunk = points.slice(i, i + per);
    if (chunk.length < 2) break;
    // Point index 0 is the start, so stop numbers are point indexes.
    const firstStop = Math.max(1, i);
    const lastStop = Math.min(stops.length, i + chunk.length - 1);
    links.push({ url: directionsUrl(chunk, mode), label: `Stops ${firstStop}–${lastStop}` });
  }
  if (links.length === 1) links[0].label = 'Whole route';
  return links;
}
