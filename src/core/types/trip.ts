import type { Category } from './attraction';
import type { LatLng } from './geo';

export type WalkingAbility = 'easy' | 'moderate' | 'lots';
export type BudgetLevel = 'low' | 'medium' | 'high';
/** 'walk' = walking only. 'walk+transit' allows transit/taxi for longer hops. */
export type TransportMode = 'walk' | 'walk+transit';

export const DEFAULT_DEADLINE_BUFFER_MINUTES = 60;

/** Something the user cannot miss: the itinerary must end here, buffer respected. */
export interface HardDeadline {
  label: string;
  /** e.g. "Ship all-aboard", "Flight", "Meeting". */
  kind: 'flight' | 'ship' | 'train' | 'meeting' | 'other';
  returnPoint: LatLng;
  returnPointName: string;
  /** ISO 8601 with offset, the moment the user must be at the return point. */
  at: string;
  /** Minutes before `at` the itinerary must finish. Default 60. */
  bufferMinutes: number;
}

export interface TripSettings {
  destinationId: string;
  startPoint: LatLng;
  startPointName: string;
  /** ISO 8601 with offset. */
  startTime: string;
  /** ISO 8601 with offset. Ignored for scheduling when `deadline` is set (deadline wins). */
  endTime: string;
  deadline?: HardDeadline;
  groupSize: number;
  walking: WalkingAbility;
  budget: BudgetLevel;
  transport: TransportMode;
  /** 0-5 chips picked in quick taste setup. */
  interests: Category[];
}
