import type { LatLng } from './geo';
import type { TripSettings } from './trip';

export type LegMode = 'walk' | 'transit' | 'taxi';
export type RouteProvider = 'openrouteservice' | 'osrm' | 'estimate';

export interface RouteLeg {
  fromId: string;
  toId: string;
  mode: LegMode;
  distanceMeters: number;
  durationMinutes: number;
  /** Polyline for the map; absent for straight-line estimates. */
  geometry?: LatLng[];
  provider: RouteProvider;
  /** Neighborhood ids the leg passes through, for "via Alfama" labels. */
  viaNeighborhoodIds?: string[];
}

export interface ItineraryStop {
  attractionId: string;
  /** ISO timestamps. */
  arrive: string;
  depart: string;
  /** Leg that brings the user here from the previous stop (or the start point). */
  legIn: RouteLeg;
  mustDo: boolean;
  isMealStop: boolean;
}

export type ItineraryWarningCode =
  | 'closed-at-arrival'
  | 'tight-deadline'
  | 'dropped-must-do'
  | 'rain-forecast'
  | 'passes-avoid-area';

export interface ItineraryWarning {
  code: ItineraryWarningCode;
  message: string;
  attractionId?: string;
}

export interface Itinerary {
  id: string;
  /** ISO timestamp. */
  createdAt: string;
  settings: TripSettings;
  stops: ItineraryStop[];
  /** Final leg back to the deadline return point, if a deadline is set. */
  returnLeg?: RouteLeg;
  /** ISO timestamp when the plan ends (arrival at return point if a deadline is set). */
  endsAt: string;
  warnings: ItineraryWarning[];
}
