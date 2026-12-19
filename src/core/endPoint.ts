/**
 * Where the day ends. A deadline's return point wins; otherwise the day is a
 * round trip back to the start point unless the user turned that off.
 */
import type { LatLng, TripSettings } from './types';

export interface EndPoint {
  location: LatLng;
  name: string;
  /** 'deadline': be there for the deadline. 'start': back where the day began. */
  kind: 'deadline' | 'start';
}

export function endPointOf(s: Pick<TripSettings, 'deadline' | 'startPoint' | 'startPointName' | 'roundTrip'>): EndPoint | undefined {
  if (s.deadline) return { location: s.deadline.returnPoint, name: s.deadline.returnPointName, kind: 'deadline' };
  if (s.roundTrip !== false) return { location: s.startPoint, name: s.startPointName, kind: 'start' };
  return undefined;
}
