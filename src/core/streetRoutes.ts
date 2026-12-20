/**
 * Street-following walking routes. The scheduler plans with straight-line
 * estimates (instant, works offline); when real routes arrive from a routing
 * service they replace the estimate for that walk: real distance and time, the
 * street geometry for the map, and the neighborhoods it really passes through.
 *
 * Rides with no real transit line get a road route the same way, drawn as a taxi.
 *
 * Pure: the network part lives in services/streetRoutes.ts.
 */
import { pathIsClear, neighborhoodsAlong } from './routing';
import { pointInArea } from './geo';
import type { AreaGeometry, LatLng, NeighborhoodFeature, RouteLeg } from './types';

export interface StreetLeg {
  distanceMeters: number;
  durationMinutes: number;
  /** The street path, start to end. */
  geometry: LatLng[];
}

/** Cache key for a walk: its estimate path (end points and detour points) at about 1 m precision. */
export function streetKey(points: LatLng[]): string {
  return points.map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join('>');
}

/** Cache key for a taxi's road route between a leg's two end points (kept apart from walks). */
export function roadKey(points: LatLng[]): string {
  return `car:${streetKey([points[0], points[points.length - 1]])}`;
}

/** How a road route becomes a taxi time: cars in town rarely keep the router's free-flow speed. */
export const TAXI = {
  /** Router times assume empty roads; city traffic is slower. */
  trafficFactor: 1.3,
  /** Finding or waiting for a taxi. */
  pickupMinutes: 4,
  /** A taxi replaces a real transit ride only if it saves at least this many minutes... */
  muchFasterByMinutes: 20,
  /** ...and takes at most this share of the ride's time. */
  muchFasterRatio: 0.6,
  /** Rides shorter than this never get a taxi comparison (no road route is fetched for them). */
  compareRidesOverMinutes: 30,
};

/** Pure: whether a taxi saves enough time over a transit ride to suggest it instead. */
export function taxiIsMuchFaster(rideMinutes: number, taxiMinutes: number): boolean {
  return rideMinutes - taxiMinutes >= TAXI.muchFasterByMinutes && taxiMinutes <= rideMinutes * TAXI.muchFasterRatio;
}

export type RouteProfile = 'foot' | 'car';

/**
 * Legs that still use the estimate and could get a real route: walks get a street
 * route (foot), and rides without a real transit line get a road route for a taxi (car).
 * Long transit rides get one too, so a much faster taxi can be suggested instead.
 */
export function legsNeedingStreetRoutes(
  legs: RouteLeg[],
  have: ReadonlyMap<string, StreetLeg>,
): { key: string; points: LatLng[]; profile: RouteProfile }[] {
  const out = new Map<string, { points: LatLng[]; profile: RouteProfile }>();
  for (const l of legs) {
    if (l.blocked || l.provider === 'osrm' || !l.points || l.points.length < 2) continue;
    if (l.mode === 'walk') {
      const key = streetKey(l.points);
      if (!have.has(key)) out.set(key, { points: l.points, profile: 'foot' });
    } else if (!l.ride || l.durationMinutes > TAXI.compareRidesOverMinutes) {
      const key = roadKey(l.points);
      if (!have.has(key)) out.set(key, { points: [l.points[0], l.points[l.points.length - 1]], profile: 'car' });
    }
  }
  return [...out].map(([key, v]) => ({ key, ...v }));
}

/**
 * Lay a street route over an estimated walking leg. With flagged areas to
 * avoid, a street route that crosses one is not used (the detour estimate
 * stays, with a note), because the planner promised not to route through them.
 */
export function applyStreetRoute(
  leg: RouteLeg,
  street: StreetLeg | undefined,
  avoid: AreaGeometry[],
  neighborhoods: NeighborhoodFeature[],
): RouteLeg {
  if (!street || leg.mode !== 'walk' || leg.blocked || !leg.points || street.geometry.length < 2) return leg;
  const from = leg.points[0];
  const to = leg.points[leg.points.length - 1];
  const relevant = avoid.filter((g) => !pointInArea(from, g) && !pointInArea(to, g));
  if (relevant.length && !pathIsClear(street.geometry, relevant)) {
    return { ...leg, note: 'The street route crosses a flagged area, so this keeps the estimated detour instead' };
  }
  return {
    ...leg,
    provider: 'osrm',
    distanceMeters: Math.round(street.distanceMeters),
    durationMinutes: Math.max(1, Math.ceil(street.durationMinutes)),
    geometry: street.geometry,
    viaNeighborhoodIds: neighborhoodsAlong(street.geometry, neighborhoods),
    note: undefined,
  };
}

/**
 * Lay a road route over a ride that has no real transit line, so it reads as a
 * taxi that follows the roads, with a driving time (traffic and pickup added).
 * A road route through a flagged area is not used, as for walks.
 */
export function applyRoadRoute(
  leg: RouteLeg,
  road: StreetLeg | undefined,
  avoid: AreaGeometry[],
  neighborhoods: NeighborhoodFeature[],
): RouteLeg {
  if (!road || leg.mode === 'walk' || leg.ride || leg.blocked || !leg.points || road.geometry.length < 2) return leg;
  const from = leg.points[0];
  const to = leg.points[leg.points.length - 1];
  const relevant = avoid.filter((g) => !pointInArea(from, g) && !pointInArea(to, g));
  if (relevant.length && !pathIsClear(road.geometry, relevant)) {
    return { ...leg, note: 'The road route crosses a flagged area, so this keeps the rough estimate. Ask the driver to go around it.' };
  }
  return {
    ...leg,
    provider: 'osrm',
    distanceMeters: Math.round(road.distanceMeters),
    durationMinutes: Math.max(1, Math.ceil(road.durationMinutes * TAXI.trafficFactor + TAXI.pickupMinutes)),
    geometry: road.geometry,
    viaNeighborhoodIds: neighborhoodsAlong(road.geometry, neighborhoods),
    note: undefined,
  };
}
