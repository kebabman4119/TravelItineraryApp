/**
 * Pure geometry helpers. No network, no React Native.
 * Stage (c) adds routing estimates on top of these.
 */
import type { AreaGeometry, BBox, LatLng, Position } from './types';

const EARTH_RADIUS_M = 6_371_000;
const toRad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance in meters. */
export function haversineMeters(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

export function inBBox(p: LatLng, [minLng, minLat, maxLng, maxLat]: BBox): boolean {
  return p.lng >= minLng && p.lng <= maxLng && p.lat >= minLat && p.lat <= maxLat;
}

/** Ray-casting test against one ring of [lng, lat] positions. Hot path: plain indexing, no destructuring. */
function inRing(lng: number, lat: number, ring: Position[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const pi = ring[i];
    const pj = ring[j];
    const xi = pi[0], yi = pi[1], xj = pj[0], yj = pj[1];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Bounding box of an area's outer rings, worked out once per geometry object. */
const boxes = new WeakMap<AreaGeometry, BBox>();
export function boxOf(geometry: AreaGeometry): BBox {
  let b = boxes.get(geometry);
  if (!b) {
    let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity;
    const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
    for (const poly of polygons) {
      for (const q of poly[0] ?? []) {
        if (q[0] < minLng) minLng = q[0];
        if (q[0] > maxLng) maxLng = q[0];
        if (q[1] < minLat) minLat = q[1];
        if (q[1] > maxLat) maxLat = q[1];
      }
    }
    b = [minLng, minLat, maxLng, maxLat];
    boxes.set(geometry, b);
  }
  return b;
}

/** True if the point is inside the outer ring and outside every hole. */
export function pointInArea(p: LatLng, geometry: AreaGeometry): boolean {
  const b = boxOf(geometry);
  if (p.lng < b[0] || p.lng > b[2] || p.lat < b[1] || p.lat > b[3]) return false;
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  for (const poly of polygons) {
    if (!poly.length || !inRing(p.lng, p.lat, poly[0])) continue;
    let inHole = false;
    for (let h = 1; h < poly.length; h++) if (inRing(p.lng, p.lat, poly[h])) { inHole = true; break; }
    if (!inHole) return true;
  }
  return false;
}
