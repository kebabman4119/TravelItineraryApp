import type { LatLng } from './geo';
import type { LocalTime, TripSettings } from './trip';

/** 'transit' means "transit or taxi"; the MVP doesn't pick a specific line. */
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
  /** Detour points used to stay out of flagged areas (straight-line estimates). */
  waypoints?: LatLng[];
  /**
   * Walking legs: the estimate's path including both end points (and any detour
   * points). Street routing asks for a real route through exactly these points,
   * and uses them as the cache key.
   */
  points?: LatLng[];
  provider: RouteProvider;
  /** Neighborhood ids the leg passes through, for "via Alfama" labels and caution badges. */
  viaNeighborhoodIds?: string[];
  /** True if no route avoiding flagged areas exists for this leg. */
  blocked?: boolean;
  note?: string;
}

export interface ItineraryStop {
  attractionId: string;
  /** Local wall-clock times in the destination's zone. */
  arrive: LocalTime;
  /** When the visit starts (after waiting for opening time, if any). */
  start: LocalTime;
  depart: LocalTime;
  waitMinutes: number;
  visitMinutes: number;
  /** Breathing room kept after the visit, before leaving (set by the trip's pace). Included in `depart`. */
  spareMinutes?: number;
  /** Leg that brings the user here from the previous stop (or the start point). */
  legIn: RouteLeg;
  mustDo: boolean;
  isMealStop: boolean;
  /** Added by the planner (e.g. a meal stop), not from the user's likes. */
  suggested: boolean;
}

export type DidNotFitReason =
  | 'not-enough-time'
  | 'closed-during-window'
  | 'closed-at-that-time'
  | 'no-safe-route'
  | 'removed-by-user';

export interface DidNotFit {
  attractionId: string;
  reason: DidNotFitReason;
  mustDo: boolean;
}

export type ItineraryWarningCode =
  | 'dropped-must-do'
  | 'tight-deadline'
  | 'deadline-unreachable'
  | 'rain-forecast'
  | 'no-safe-route'
  | 'elevated-caution-on-route'
  | 'no-meal-stop';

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
  /** Local time the plan ends (arrival at the return point if a deadline is set). */
  endsAt: LocalTime;
  /** Unused minutes before the effective end (deadline minus buffer, or end time). */
  slackMinutes: number;
  /** Every liked place that isn't in the plan, with why. Likes are never dropped silently. */
  didNotFit: DidNotFit[];
  warnings: ItineraryWarning[];
  /** Sunset used for "after dark" rules, local minutes since midnight. */
  sunsetMinutes: number;
}
