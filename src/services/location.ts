/**
 * "Where am I?" for live mode: one position fix from the device (GPS on a phone,
 * the browser's location on the web). Asks permission the first time.
 */
import * as Location from 'expo-location';

import type { LatLng } from '../core/types';

export type HereResult = { ok: true; location: LatLng; accuracyMeters?: number } | { ok: false; reason: string };

export async function getHere(timeoutMs = 15_000): Promise<HereResult> {
  try {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (perm.status !== 'granted') return { ok: false, reason: 'Location permission was not given.' };
    const fix = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      new Promise<null>((r) => setTimeout(() => r(null), timeoutMs)),
    ]);
    const pos = fix ?? (await Location.getLastKnownPositionAsync().catch(() => null));
    if (!pos) return { ok: false, reason: 'Your location took too long to find.' };
    return { ok: true, location: { lat: pos.coords.latitude, lng: pos.coords.longitude }, accuracyMeters: pos.coords.accuracy ?? undefined };
  } catch (e) {
    return { ok: false, reason: (e as Error).message || 'Location is not available on this device.' };
  }
}
