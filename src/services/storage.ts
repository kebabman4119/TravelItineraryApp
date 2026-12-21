/**
 * Local, on-device persistence (no accounts). AsyncStorage works in Expo Go
 * and falls back to localStorage on web.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

const PREFIX = 'travel-itinerary:v1:';

export const StorageKeys = {
  trip: 'trip',
  profile: 'profile',
  itinerary: 'itinerary',
  /** Pins, removals and the user's own order, so an edited plan survives a restart. */
  edits: 'edits',
  /** Street walking routes already fetched (see services/streetRoutes.ts). */
  streetRoutes: 'street-routes',
  /** Transit rides already looked up (see services/transitRides.ts). */
  transitRides: 'transit-rides',
  /** Every planned day, for the Saved days tab (see core/savedDays.ts). */
  savedDays: 'saved-days',
  /** Stops ticked off in live mode. */
  progress: 'progress',
  /** Notes, expenses, people and reservations for one trip day (destination + date). */
  extras: (destinationId: string, date: string) => `extras:${destinationId}|${date}`,
  /** Google Places key, settings and this month's usage counters. Only on this device. */
  googleKey: 'google-places-key',
  googleSettings: 'google-places-settings',
  googleUsage: 'google-places-usage',
  /** Last good forecast per destination and date (works offline). */
  weather: (destinationId: string, date: string) => `weather:${destinationId}:${date}`,
  /** Last loaded destination data (attractions, neighborhoods) for offline use. */
  destination: (destinationId: string) => `destination:${destinationId}`,
} as const;

/** Identifies one trip, so saved edits and progress aren't applied to a different one. */
export function tripKey(s: { destinationId: string; date: string; startTime: string }): string {
  return `${s.destinationId}|${s.date}|${s.startTime}`;
}

/** Resolves true when the value was stored. On failure (storage full or unavailable) the app keeps working in memory. */
export async function saveJson<T>(key: string, value: T): Promise<boolean> {
  try {
    await AsyncStorage.setItem(PREFIX + key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export async function loadJson<T>(key: string): Promise<T | undefined> {
  try {
    const raw = await AsyncStorage.getItem(PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined;
  }
}

export async function removeKey(key: string): Promise<void> {
  try {
    await AsyncStorage.removeItem(PREFIX + key);
  } catch {
    /* ignore */
  }
}
