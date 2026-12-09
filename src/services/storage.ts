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
} as const;

export async function saveJson<T>(key: string, value: T): Promise<void> {
  try {
    await AsyncStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // Storage full or unavailable: the app keeps working in memory.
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
