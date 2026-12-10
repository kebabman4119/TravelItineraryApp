import { estimateLeg, findClearPath, neighborhoodsAlong, pathIsClear, segmentCrossesArea } from '../src/core/routing';
import type { AreaGeometry, NeighborhoodFeature, Position } from '../src/core/types';

const square = (minLng: number, minLat: number, maxLng: number, maxLat: number): Position[] => [
  [minLng, minLat],
  [maxLng, minLat],
  [maxLng, maxLat],
  [minLng, maxLat],
  [minLng, minLat],
];
const poly = (ring: Position[], ...holes: Position[][]): AreaGeometry => ({ type: 'Polygon', coordinates: [ring, ...holes] });

// ~1.1 km per 0.01 degree at the equator.
const A = { lat: 0, lng: 0 };
const B = { lat: 0, lng: 0.02 };
const block = poly(square(0.008, -0.002, 0.012, 0.002)); // sits on the straight line A->B

const walkOpts = { transport: 'walk' as const, walking: 'moderate' as const, avoid: [] };

describe('walking estimate', () => {
  it('uses straight line x 1.3 at 4.5 km/h', () => {
    const leg = estimateLeg('a', A, 'b', { lat: 0, lng: 0.009 }, walkOpts); // ~1.0 km
    expect(leg.mode).toBe('walk');
    expect(leg.distanceMeters).toBeGreaterThan(1250);
    expect(leg.distanceMeters).toBeLessThan(1350);
    expect(leg.durationMinutes).toBeGreaterThanOrEqual(17);
    expect(leg.durationMinutes).toBeLessThanOrEqual(18);
    expect(leg.provider).toBe('estimate');
  });

  it('switches long hops to transit/taxi only when allowed', () => {
    const far = { lat: 0, lng: 0.045 }; // ~5 km
    expect(estimateLeg('a', A, 'b', far, walkOpts).mode).toBe('walk');
    const t = estimateLeg('a', A, 'b', far, { ...walkOpts, transport: 'walk+transit' });
    expect(t.mode).toBe('transit');
    expect(t.durationMinutes).toBeLessThan(estimateLeg('a', A, 'b', far, walkOpts).durationMinutes);
  });

  it('keeps short hops on foot even with transit allowed', () => {
    const near = { lat: 0, lng: 0.005 };
    expect(estimateLeg('a', A, 'b', near, { ...walkOpts, transport: 'walk+transit' }).mode).toBe('walk');
  });
});

describe('avoid areas', () => {
  it('detects a segment crossing a polygon', () => {
    expect(segmentCrossesArea(A, B, block)).toBe(true);
    expect(segmentCrossesArea({ lat: 0.01, lng: 0 }, { lat: 0.01, lng: 0.02 }, block)).toBe(false);
  });

  it('detours around a flagged area instead of crossing it', () => {
    const direct = estimateLeg('a', A, 'b', B, walkOpts);
    const leg = estimateLeg('a', A, 'b', B, { ...walkOpts, avoid: [block] });
    expect(leg.blocked).toBeFalsy();
    expect(leg.waypoints?.length).toBeGreaterThan(0);
    expect(pathIsClear([A, ...leg.waypoints!, B], [block])).toBe(true);
    expect(leg.durationMinutes).toBeGreaterThan(direct.durationMinutes);
    expect(leg.note).toMatch(/Detour/);
  });

  it('marks a walking leg blocked when there is no way around', () => {
    // A ring-shaped flagged area with the start point in its hole: every way out crosses it.
    const ring = poly(square(-0.01, -0.01, 0.01, 0.01), square(-0.003, -0.003, 0.003, 0.003));
    expect(findClearPath(A, B, [ring])).toBeUndefined();
    const leg = estimateLeg('a', A, 'b', B, { ...walkOpts, avoid: [ring] });
    expect(leg.blocked).toBe(true);
    expect(leg.note).toMatch(/No walking route/);
  });

  it('uses transit/taxi instead when allowed and walking is blocked', () => {
    const ring = poly(square(-0.01, -0.01, 0.01, 0.01), square(-0.003, -0.003, 0.003, 0.003));
    const leg = estimateLeg('a', A, 'b', B, { ...walkOpts, transport: 'walk+transit', avoid: [ring] });
    expect(leg.blocked).toBeFalsy();
    expect(leg.mode).toBe('transit');
  });

  it('ignores an area that contains the start or end point', () => {
    const aroundStart = poly(square(-0.002, -0.002, 0.002, 0.002));
    const leg = estimateLeg('a', A, 'b', B, { ...walkOpts, avoid: [aroundStart] });
    expect(leg.blocked).toBeFalsy();
    expect(leg.waypoints).toBeUndefined();
  });
});

describe('neighborhoods along a route', () => {
  const nb = (id: string, ring: Position[], cautionLevel: 'low' | 'elevated'): NeighborhoodFeature => ({
    type: 'Feature',
    geometry: poly(ring),
    properties: {
      id,
      destinationId: 'test',
      name: id,
      character: 'x',
      description: 'x',
      tags: [],
      visitorStatus: 'fine',
      cautionLevel,
      cautionReason: 'x',
      statusNote: 'x',
      statusSources: [],
      interesting: false,
      verified: false,
    },
  });
  it('lists every neighborhood a leg passes through, in order', () => {
    const west = nb('west', square(-0.001, -0.001, 0.009, 0.001), 'low');
    const east = nb('east', square(0.011, -0.001, 0.021, 0.001), 'elevated');
    expect(neighborhoodsAlong([A, B], [east, west])).toEqual(['west', 'east']);
    const leg = estimateLeg('a', A, 'b', B, { ...walkOpts, neighborhoods: [west, east] });
    expect(leg.viaNeighborhoodIds).toEqual(['west', 'east']);
  });
});
