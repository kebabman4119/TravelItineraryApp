/**
 * Offline route estimates (no API key needed) plus avoid-area handling.
 *
 *  - Walking: straight-line distance x 1.3 at 4.5 km/h.
 *  - Transit/taxi (only if the user allows it): used when the walk is longer
 *    than their comfortable leg length; fixed overhead + 1.3 x distance at 18 km/h.
 *  - Avoid areas: if a straight leg crosses an avoided polygon, try detours via
 *    points just outside the polygon's corners. If none works, fall back to
 *    transit/taxi when allowed, otherwise mark the leg blocked so the scheduler
 *    can say so instead of routing through.
 *
 * Real street routes (OSRM foot profile, see streetRoutes.ts) and real transit
 * lines (OpenStreetMap, see transitRides.ts) are laid over these estimates
 * afterwards, and the same avoid checks run against them.
 */
import { haversineMeters, pointInArea } from './geo';
import type { AreaGeometry, LatLng, LegMode, NeighborhoodFeature, Position, RouteLeg, TransportMode, WalkingAbility } from './types';

export const ROUTING = {
  detourFactor: 1.3,
  walkKmh: 4.5,
  transitKmh: 18,
  /** Waiting, walking to the stop, hailing a taxi, etc. */
  transitOverheadMin: 10,
  /** Walks longer than this become transit/taxi when the user allows it. */
  maxComfortWalkKm: { easy: 1.2, moderate: 2, lots: 3 } as Record<WalkingAbility, number>,
  /** How far outside an avoided polygon's corner detour points sit, in degrees (~110 m). */
  detourMarginDeg: 0.001,
  /** Spacing of sample points used to list neighborhoods along a leg. */
  sampleEveryM: 100,
};

export interface RouteOptions {
  transport: TransportMode;
  walking: WalkingAbility;
  /** Polygons the leg must not cross (already filtered for time of day). */
  avoid: AreaGeometry[];
  /** Used to list the neighborhoods a leg passes through. */
  neighborhoods?: NeighborhoodFeature[];
}

const walkMinutes = (m: number) => ((m * ROUTING.detourFactor) / 1000 / ROUTING.walkKmh) * 60;
const transitMinutes = (m: number) =>
  ROUTING.transitOverheadMin + ((m * ROUTING.detourFactor) / 1000 / ROUTING.transitKmh) * 60;

// ---------------------------------------------------------------------------
// Geometry: does a straight segment touch a polygon?
// ---------------------------------------------------------------------------

function cross(o: Position, a: Position, b: Position) {
  return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
}

function segmentsIntersect(p1: Position, p2: Position, q1: Position, q2: Position): boolean {
  const d1 = cross(q1, q2, p1);
  const d2 = cross(q1, q2, p2);
  const d3 = cross(p1, p2, q1);
  const d4 = cross(p1, p2, q2);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

const toPos = (p: LatLng): Position => [p.lng, p.lat];

export function segmentCrossesArea(a: LatLng, b: LatLng, area: AreaGeometry): boolean {
  if (pointInArea(a, area) || pointInArea(b, area)) return true;
  const mid = { lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 };
  if (pointInArea(mid, area)) return true;
  const polys = area.type === 'Polygon' ? [area.coordinates] : area.coordinates;
  const pa = toPos(a);
  const pb = toPos(b);
  for (const poly of polys) {
    for (const ring of poly) {
      for (let i = 0; i < ring.length - 1; i++) {
        if (segmentsIntersect(pa, pb, ring[i], ring[i + 1])) return true;
      }
    }
  }
  return false;
}

export function pathIsClear(points: LatLng[], avoid: AreaGeometry[]): boolean {
  for (let i = 0; i < points.length - 1; i++) {
    if (avoid.some((g) => segmentCrossesArea(points[i], points[i + 1], g))) return false;
  }
  return true;
}

function pathMeters(points: LatLng[]): number {
  let m = 0;
  for (let i = 0; i < points.length - 1; i++) m += haversineMeters(points[i], points[i + 1]);
  return m;
}

/** Points just outside each avoided polygon's bounding-box corners. */
function detourCandidates(avoid: AreaGeometry[]): LatLng[] {
  const out: LatLng[] = [];
  const m = ROUTING.detourMarginDeg;
  for (const g of avoid) {
    const positions = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).flat(2) as Position[];
    const lngs = positions.map((p) => p[0]);
    const lats = positions.map((p) => p[1]);
    const [minLng, maxLng, minLat, maxLat] = [Math.min(...lngs), Math.max(...lngs), Math.min(...lats), Math.max(...lats)];
    out.push(
      { lat: minLat - m, lng: minLng - m },
      { lat: minLat - m, lng: maxLng + m },
      { lat: maxLat + m, lng: minLng - m },
      { lat: maxLat + m, lng: maxLng + m },
    );
  }
  return out;
}

/** Shortest clear path from a to b with up to two detour points, or undefined. */
export function findClearPath(a: LatLng, b: LatLng, avoid: AreaGeometry[]): LatLng[] | undefined {
  const direct = [a, b];
  if (pathIsClear(direct, avoid)) return direct;
  const cands = detourCandidates(avoid);
  let best: LatLng[] | undefined;
  let bestM = Infinity;
  const consider = (path: LatLng[]) => {
    const m = pathMeters(path);
    if (m < bestM && pathIsClear(path, avoid)) {
      best = path;
      bestM = m;
    }
  };
  for (const c of cands) consider([a, c, b]);
  if (!best) for (const c1 of cands) for (const c2 of cands) if (c1 !== c2) consider([a, c1, c2, b]);
  return best;
}

// ---------------------------------------------------------------------------
// Neighborhoods along a path (for "via Alfama" labels and caution badges)
// ---------------------------------------------------------------------------

export function neighborhoodsAlong(points: LatLng[], features: NeighborhoodFeature[] = []): string[] {
  const seen: string[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const steps = Math.max(1, Math.ceil(haversineMeters(a, b) / ROUTING.sampleEveryM));
    for (let s = 0; s <= steps; s++) {
      const p = { lat: a.lat + ((b.lat - a.lat) * s) / steps, lng: a.lng + ((b.lng - a.lng) * s) / steps };
      for (const f of features) {
        if (!seen.includes(f.properties.id) && pointInArea(p, f.geometry)) seen.push(f.properties.id);
      }
    }
  }
  return seen;
}

// ---------------------------------------------------------------------------
// The leg estimate
// ---------------------------------------------------------------------------

export function estimateLeg(fromId: string, from: LatLng, toId: string, to: LatLng, opts: RouteOptions): RouteLeg {
  const straight = haversineMeters(from, to);
  const allowTransit = opts.transport === 'walk+transit';
  const comfortM = ROUTING.maxComfortWalkKm[opts.walking] * 1000;

  // An area that contains the start or end point can't be avoided (you're
  // already there or must go there), so only check the areas in between.
  const avoid = opts.avoid.filter((g) => !pointInArea(from, g) && !pointInArea(to, g));
  const path = findClearPath(from, to, avoid);
  const base = { fromId, toId, provider: 'estimate' as const };

  if (!path) {
    // No walkable way around. A vehicle can take another road; walking can't.
    if (allowTransit) {
      return {
        ...base,
        mode: 'transit',
        distanceMeters: Math.round(straight * ROUTING.detourFactor),
        durationMinutes: Math.ceil(transitMinutes(straight * 1.5)),
        note: 'Transit/taxi to stay out of a flagged area',
        points: [from, to],
      };
    }
    return {
      ...base,
      mode: 'walk',
      distanceMeters: Math.round(straight * ROUTING.detourFactor),
      durationMinutes: Math.ceil(walkMinutes(straight)),
      blocked: true,
      note: 'No walking route found that avoids flagged areas',
    };
  }

  const meters = pathMeters(path);
  const detoured = path.length > 2;
  let mode: LegMode = 'walk';
  let minutes = walkMinutes(meters);
  if (allowTransit && meters * ROUTING.detourFactor > comfortM && transitMinutes(meters) < minutes) {
    mode = 'transit';
    minutes = transitMinutes(meters);
  }
  return {
    ...base,
    mode,
    distanceMeters: Math.round(meters * ROUTING.detourFactor),
    durationMinutes: Math.max(1, Math.ceil(minutes)),
    waypoints: detoured ? path.slice(1, -1) : undefined,
    points: mode === 'walk' ? path : [from, to],
    viaNeighborhoodIds: neighborhoodsAlong(path, opts.neighborhoods),
    note: detoured ? 'Detour around a flagged area' : undefined,
  };
}
