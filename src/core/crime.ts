/**
 * Turning police-reported crime counts into a relative caution level for each
 * neighborhood of one city. Pure logic.
 *
 * Rules, on purpose:
 *  - Only reported counts from an official open-data source are used; never
 *    demographics, never invented numbers.
 *  - The result is RELATIVE to the city's other areas ("higher than most other
 *    areas here"), never an absolute safety score.
 *  - The most it ever says is "elevated". It never sets "high" or "avoid", so it
 *    never changes routing.
 *  - Too little data, or too few areas to compare, gives "unknown" again.
 *  - Busy areas record more crime simply because more people are there; the text
 *    says so.
 */
import type { CautionLevel, Position } from './types';

export interface AreaCount {
  id: string;
  /** Reported incidents of the counted kinds in the period. */
  count: number;
  areaKm2: number;
}

export interface AreaRating {
  id: string;
  level: Exclude<CautionLevel, 'high'>;
  perKm2: number;
}

export const CRIME_TUNING = {
  /** Need at least this many areas to compare. */
  minAreas: 5,
  /** Need at least this many incidents in all, or the numbers are too small to mean anything. */
  minTotal: 40,
  /** Areas in the top share (by incidents per km²) are "elevated"... */
  topShare: 0.25,
  /** ...but only if also at least this many times the city's median. */
  minTimesMedian: 1.5,
  /** Ignore slivers: areas smaller than this can't be rated reliably. */
  minAreaKm2: 0.05,
};

export function rateAreas(counts: AreaCount[]): AreaRating[] | undefined {
  const usable = counts.filter((c) => c.areaKm2 >= CRIME_TUNING.minAreaKm2 && Number.isFinite(c.count));
  const total = usable.reduce((n, c) => n + c.count, 0);
  if (usable.length < CRIME_TUNING.minAreas || total < CRIME_TUNING.minTotal) return undefined;
  const rows = usable.map((c) => ({ id: c.id, perKm2: c.count / c.areaKm2 })).sort((a, b) => b.perKm2 - a.perKm2);
  const sorted = rows.map((r) => r.perKm2).sort((a, b) => a - b);
  const median = sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
  const topN = Math.max(1, Math.floor(rows.length * CRIME_TUNING.topShare));
  return rows.map((r, i) => ({
    id: r.id,
    perKm2: r.perKm2,
    level: i < topN && r.perKm2 >= median * CRIME_TUNING.minTimesMedian ? 'elevated' : 'low',
  }));
}

/** Approximate polygon area in km² (equirectangular; fine at city scale). Ring is [lng, lat][]. */
export function ringAreaKm2(ring: Position[]): number {
  if (ring.length < 4) return 0;
  const lat0 = (ring.reduce((s, p) => s + p[1], 0) / ring.length) * (Math.PI / 180);
  const kx = 111.32 * Math.cos(lat0);
  const ky = 110.57;
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const [x1, y1] = [ring[i][0] * kx, ring[i][1] * ky];
    const [x2, y2] = [ring[i + 1][0] * kx, ring[i + 1][1] * ky];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) / 2;
}

/** At most `max` evenly spaced vertices of a ring, as the "lat,lng:lat,lng" string police.uk wants. */
export function policePoly(ring: Position[], max = 24): string {
  const pts = ring.slice(0, -1); // drop the closing duplicate
  const step = Math.max(1, Math.ceil(pts.length / max));
  const picked = pts.filter((_, i) => i % step === 0);
  return picked.map(([lng, lat]) => `${lat.toFixed(5)},${lng.toFixed(5)}`).join(':');
}

export function monthBefore(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export const POLICE_UK_CATEGORIES = ['violent-crime', 'robbery', 'theft-from-the-person'] as const;

export const CRIME_NOTE =
  'Based on police-reported incidents of violent crime, robbery and theft from the person, compared with the other areas of this city. Busy areas record more because more people are there, so this is a rough guide, not a measure of how safe it is to visit. Conditions change: check local advice.';
