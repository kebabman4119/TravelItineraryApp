/** Small fetch helpers for the live sources: timeouts and an app identifier. */
import { Platform } from 'react-native';

/**
 * OSM's services ask apps to identify themselves. Browsers send their own
 * User-Agent and Referer (and setting one would trigger a CORS preflight), so
 * the header is only added on phones.
 */
const APP_HEADERS: Record<string, string> =
  Platform.OS === 'web' ? {} : { 'User-Agent': 'TravelItineraryApp/0.1 (Expo MVP; github.com/kebabman4119/TravelItineraryApp)' };

export async function fetchJson<T = unknown>(url: string, init: RequestInit = {}, timeoutMs = 30_000): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...init,
      headers: { Accept: 'application/json', ...APP_HEADERS, ...(init.headers as Record<string, string> | undefined) },
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}
