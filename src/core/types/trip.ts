import type { Category } from './attraction';
import type { LatLng } from './geo';

export type WalkingAbility = 'easy' | 'moderate' | 'lots';
export type BudgetLevel = 'low' | 'medium' | 'high';
/** 'walk' = walking only. 'walk+transit' allows transit/taxi for longer hops. */
export type TransportMode = 'walk' | 'walk+transit';

export const DEFAULT_DEADLINE_BUFFER_MINUTES = 60;

/**
 * All trip times are wall-clock times in the destination's time zone
 * (Destination.timeZone), the same zone opening hours use. That keeps the
 * scheduler free of time-zone maths; convert to absolute instants only for
 * things like the live countdown.
 */
export type LocalDate = string; // "YYYY-MM-DD"
export type LocalTime = string; // "HH:MM"

/** Something the user cannot miss: the itinerary must end here, buffer respected. */
export interface HardDeadline {
  kind: 'flight' | 'ship' | 'train' | 'meeting' | 'other';
  returnPoint: LatLng;
  returnPointName: string;
  /** Local time on the trip date when the user must be at the return point. */
  at: LocalTime;
  /** Minutes before `at` the itinerary must finish. Default 60. */
  bufferMinutes: number;
}

export interface TripSettings {
  destinationId: string;
  startPoint: LatLng;
  startPointName: string;
  date: LocalDate;
  startTime: LocalTime;
  /** Ignored for scheduling when `deadline` is set (the deadline wins). */
  endTime: LocalTime;
  deadline?: HardDeadline;
  /** Kept for saved trips; no longer asked in setup (nothing used it; the budget has its own list of people). */
  groupSize: number;
  /** The trip's pace: walking comfort and breathing room between stops (shown as Relaxed / Balanced / Packed). */
  walking: WalkingAbility;
  budget: BudgetLevel;
  transport: TransportMode;
  /** 0-5 chips picked in quick taste setup. */
  interests: Category[];
  /**
   * When true (the default), attractions inside neighborhoods flagged "avoid"
   * (or "avoid-after-dark" once it is dark) are left out, and stage (c) routing
   * must not pass through those areas. When false, the user has chosen to allow
   * them; the app still shows the warning.
   */
  avoidFlaggedAreas: boolean;
  /**
   * End the day back at the start point (a round trip home). Default true:
   * only an explicit false makes the day end at the last stop. A deadline's
   * return point always wins.
   */
  roundTrip?: boolean;
  /**
   * 'live': started from "I'm out now" (current location, starting now). The day opens
   * on the Now screen instead of the planner. Absent: planned ahead.
   */
  mode?: 'live';
}
