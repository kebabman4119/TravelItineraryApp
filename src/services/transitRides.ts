/**
 * Real transit rides for a plan's transit legs, from OpenStreetMap via the
 * same public Overpass servers the city loader uses (keyless). Answers,
 * including "no direct line", are saved on the device so a plan keeps them
 * offline and doesn't ask again.
 */
import { pickRide, transitKey, transitQuery } from '../core/transitRides';
import type { LatLng, TransitRide } from '../core/types';
import { runOverpass } from '../data/sources/live/overpass';
import { loadJson, saveJson, StorageKeys } from './storage';

/** Busy public servers often take 30-50 s for a city-center lookup, so allow more than that. */
export const RIDE_TIMEOUT_MS = 90_000;

/**
 * The quickest ride: a direct line if one serves both ends (a small, quick
 * answer), else a ride with one change (asks for every line near either end).
 * Null if neither beats walking. Throws if Overpass can't be reached.
 */
export async function fetchTransitRide(from: LatLng, to: LatLng): Promise<TransitRide | null> {
  const direct = pickRide(await runOverpass(transitQuery(from, to), RIDE_TIMEOUT_MS, from), from, to);
  if (direct) return direct;
  return pickRide(await runOverpass(transitQuery(from, to, { transfers: true }), RIDE_TIMEOUT_MS, from), from, to) ?? null;
}

const MAX_SAVED = 300;

export async function loadSavedTransitRides(): Promise<Map<string, TransitRide | null>> {
  const saved = await loadJson<[string, TransitRide | null][]>(StorageKeys.transitRides);
  return new Map(Array.isArray(saved) ? saved : []);
}

/** Keeps the newest MAX_SAVED answers. */
export async function saveTransitRides(rides: ReadonlyMap<string, TransitRide | null>): Promise<void> {
  await saveJson(StorageKeys.transitRides, [...rides].slice(-MAX_SAVED));
}

export { transitKey };
