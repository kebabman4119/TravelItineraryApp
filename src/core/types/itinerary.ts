import type { LatLng } from './geo';
import type { LocalTime, TripSettings } from './trip';

/** 'transit' means "transit or taxi" unless the leg has a real `ride` (see transitRides.ts). */
export type LegMode = 'walk' | 'transit' | 'taxi';
export type RouteProvider = 'openrouteservice' | 'osrm' | 'osm-transit' | 'estimate';

/** OSM route=* values the app rides. */
export type TransitVehicle = 'subway' | 'light_rail' | 'train' | 'monorail' | 'tram' | 'bus' | 'trolleybus' | 'ferry';

/** One line ridden from one stop to another. */
export interface RideSegment {
  vehicle: TransitVehicle;
  /** "Bus 15", "Jubilee line". */
  line: string;
  /** The operator network, if mapped ("London Underground", "Carris"). */
  network?: string;
  /** The line's end of the line in this direction, if mapped. */
  towards?: string;
  board: LatLng;
  boardName: string;
  alight: LatLng;
  alightName: string;
  /** Stops ridden (alight index minus board index). */
  stopCount: number;
  waitMinutes: number;
  rideMinutes: number;
  /** The stops ridden, board to alight. Rides saved by older versions don't have it. */
  linePath?: LatLng[];
  /** OSM relation id of the line. */
  osmRelation: number;
}

/**
 * A ride on real lines from OpenStreetMap, with at most one change. The
 * segment fields describe the first line; `change` the second.
 * Times are estimates (OSM has no timetables).
 */
export interface TransitRide extends RideSegment {
  walkToMinutes: number;
  /** From the last stop (the second line's, after a change) to the end. */
  walkFromMinutes: number;
  totalMinutes: number;
  /** All lines together. */
  rideMeters: number;
  walkMeters: number;
  /** Start, the stops ridden, end: drawn on the map. */
  path: LatLng[];
  /** A change to a second line: walk from `alight` to the second line's `board`, then ride it. */
  change?: { walkMinutes: number; ride: RideSegment };
}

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
   * and uses them as the cache key. Transit legs: just the two end points,
   * used to look up a real ride.
   */
  points?: LatLng[];
  /** Transit legs: the real line to take, when one was found. */
  ride?: TransitRide;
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
  /** Which meal this stop is, at local meal times (see core/meals.ts). */
  meal?: 'breakfast' | 'lunch' | 'dinner';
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
