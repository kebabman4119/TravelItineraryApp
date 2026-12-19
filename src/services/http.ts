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
  // A caller's own signal (e.g. "another server already answered") cancels the request too.
  const outer = init.signal;
  if (outer) {
    if (outer.aborted) ctrl.abort();
    else outer.addEventListener('abort', () => ctrl.abort(), { once: true });
  }
  const host = new URL(url).host;
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers: { Accept: 'application/json', ...APP_HEADERS, ...(init.headers as Record<string, string> | undefined) },
      signal: ctrl.signal,
    });
  } catch (e) {
    clearTimeout(timer);
    if (ctrl.signal.aborted) throw new Error(`${host} didn't answer within ${Math.round(timeoutMs / 1000)} s`);
    throw new Error(`${host} couldn't be reached (${(e as Error).message})`);
  }
  try {
    if (!res.ok) throw new Error(`${host} is busy or down (HTTP ${res.status})`);
    const text = await res.text();
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new Error(`${host} sent an error page instead of data`);
    }
  } catch (e) {
    if (ctrl.signal.aborted) throw new Error(`${host} didn't answer within ${Math.round(timeoutMs / 1000)} s`);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
