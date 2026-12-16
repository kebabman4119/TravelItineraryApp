/**
 * Street-following walking routes. The scheduler plans with straight-line
 * estimates (instant, works offline); when real routes arrive from a routing
 * service they replace the estimate for that walk: real distance and time, the
 * street geometry for the map, and the neighborhoods it really passes through.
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

/** Walking legs that still use the estimate and could get a street route. */
export function legsNeedingStreetRoutes(legs: RouteLeg[], have: ReadonlyMap<string, StreetLeg>): { key: string; points: LatLng[] }[] {
  const out = new Map<string, LatLng[]>();
  for (const l of legs) {
    if (l.mode !== 'walk' || l.blocked || l.provider === 'osrm' || !l.points || l.points.length < 2) continue;
    const key = streetKey(l.points);
    if (!have.has(key)) out.set(key, l.points);
  }
  return [...out].map(([key, points]) => ({ key, points }));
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
