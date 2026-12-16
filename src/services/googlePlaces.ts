/**
 * Optional Google Places (New) photos. Off until the user pastes an API key,
 * which is saved only on this device (never in the code, never logged). Every
 * request is counted per product and per month and stops at a safety cap; the
 * free sources (Wikipedia, Commons) stay as the fallback. Google content is kept
 * in memory for the session only, as Google's policies require.
 */
import {
  canSpend, currentUsage, DEFAULT_GOOGLE_SETTINGS, GOOGLE_CREDIT, KEY_CHECK_FIELD_MASK, parseSearch, photoMediaUrl, PLACES_SEARCH_URL,
  recordCall, redactKey, searchBody, SEARCH_FIELD_MASK, type GooglePhoto, type GoogleSettings, type GoogleSku, type GoogleUsage,
} from '../core/googlePlaces';
import type { Attraction } from '../core/types';
import { loadJson, removeKey, saveJson, StorageKeys } from './storage';

interface State {
  loaded: boolean;
  key?: string;
  settings: GoogleSettings;
  usage: GoogleUsage;
  /** Set when Google refused (bad key, API not enabled, quota hit); photos stay off until fixed or restarted. */
  problem?: string;
}

let state: State = { loaded: false, settings: DEFAULT_GOOGLE_SETTINGS, usage: currentUsage(undefined) };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((f) => f());
export const subscribeGoogle = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
export const getGoogleState = (): Readonly<State> => state;
export const googleEnabled = () => !!state.key && !state.problem;

let loading: Promise<void> | undefined;
export function loadGoogleState(): Promise<void> {
  loading ??= (async () => {
    const [key, settings, usage] = await Promise.all([
      loadJson<string>(StorageKeys.googleKey),
      loadJson<GoogleSettings>(StorageKeys.googleSettings),
      loadJson<GoogleUsage>(StorageKeys.googleUsage),
    ]);
    state = { loaded: true, key: key || undefined, settings: { ...DEFAULT_GOOGLE_SETTINGS, ...(settings ?? {}) }, usage: currentUsage(usage) };
    emit();
  })();
  return loading;
}

/** For tests. */
export function resetGoogleForTests() {
  state = { loaded: false, settings: DEFAULT_GOOGLE_SETTINGS, usage: currentUsage(undefined) };
  loading = undefined;
  session.clear();
  inflight.clear();
}

export async function setGoogleKey(key: string | undefined): Promise<void> {
  await loadGoogleState();
  const k = key?.trim() || undefined;
  state = { ...state, key: k, problem: undefined };
  session.clear();
  if (k) await saveJson(StorageKeys.googleKey, k);
  else await removeKey(StorageKeys.googleKey);
  emit();
}

export async function setGoogleSettings(settings: GoogleSettings): Promise<void> {
  await loadGoogleState();
  state = { ...state, settings };
  await saveJson(StorageKeys.googleSettings, settings);
  emit();
}

function spend(sku: GoogleSku): boolean {
  state = { ...state, usage: currentUsage(state.usage) }; // new month? start again
  if (!canSpend(state.usage, sku, state.settings)) return false;
  state = { ...state, usage: recordCall(state.usage, sku) };
  void saveJson(StorageKeys.googleUsage, state.usage);
  emit();
  return true;
}

async function post(url: string, init: RequestInit, key: string): Promise<{ status: number; json: unknown }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15_000);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    let json: unknown;
    try {
      json = JSON.parse(await res.text());
    } catch {
      json = undefined;
    }
    return { status: res.status, json };
  } catch (e) {
    throw new Error(redactKey((e as Error).message, key));
  } finally {
    clearTimeout(timer);
  }
}

function explain(status: number, json: unknown): string {
  const msg = (json as { error?: { message?: string } } | undefined)?.error?.message ?? '';
  if (status === 429) return 'Google says the quota is used up. Photos from Google are paused; free photos still work.';
  if (status === 403 || status === 400) {
    return `Google refused the key (${status}). Check that Places API (New) is enabled, billing is on, and the key restrictions allow it.${msg ? ` Google said: ${msg.slice(0, 160)}` : ''}`;
  }
  return `Google had a problem (${status}).`;
}

/** Free check (the IDs-only search is not billed): does this key work for Places API (New)? */
export async function checkGoogleKey(key: string): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const { status, json } = await post(
      PLACES_SEARCH_URL,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': KEY_CHECK_FIELD_MASK },
        body: JSON.stringify({ textQuery: 'Eiffel Tower, Paris', maxResultCount: 1 }),
      },
      key,
    );
    return status === 200 ? { ok: true } : { ok: false, message: explain(status, json) };
  } catch (e) {
    return { ok: false, message: `Couldn't reach Google (${(e as Error).message}).` };
  }
}

export interface GoogleShot {
  /** Address of the image. Short-lived; never saved. */
  uri: string;
  credit: string;
  authorName: string;
  authorUri?: string;
  /** Opens the place (and the photo's page) on Google Maps. */
  mapsUri: string;
}

/** In memory only: Google's rules don't allow saving this content. */
const session = new Map<string, GoogleShot | null>();
const inflight = new Map<string, Promise<GoogleShot | null>>();

/** A Google photo for the place, or null if Google is off, capped, has no match, or failed. Never throws. */
export function googlePhoto(a: Pick<Attraction, 'id' | 'name' | 'location'>, cityName: string): Promise<GoogleShot | null> {
  const cached = session.get(a.id);
  if (cached !== undefined) return Promise.resolve(cached);
  const running = inflight.get(a.id);
  if (running) return running;
  const job = (async () => {
    await loadGoogleState();
    const key = state.key;
    if (!key || state.problem) return null;
    if (!spend('text-search-pro')) return null; // at the safety cap: don't remember, so it works again next month
    let hit: GooglePhoto | undefined;
    try {
      const r = await post(
        PLACES_SEARCH_URL,
        { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': SEARCH_FIELD_MASK }, body: JSON.stringify(searchBody(a, cityName)) },
        key,
      );
      if (r.status !== 200) {
        state = { ...state, problem: explain(r.status, r.json) };
        emit();
        return null;
      }
      hit = parseSearch(r.json, a);
      if (!hit) {
        session.set(a.id, null);
        return null;
      }
      if (!spend('place-photos')) return null;
      const m = await post(photoMediaUrl(hit.photoName), { method: 'GET', headers: { 'X-Goog-Api-Key': key } }, key);
      const uri = (m.json as { photoUri?: string } | undefined)?.photoUri;
      if (m.status !== 200 || !uri) {
        if (m.status === 429 || m.status === 403) {
          state = { ...state, problem: explain(m.status, m.json) };
          emit();
        }
        return null;
      }
      const shot: GoogleShot = { uri, credit: GOOGLE_CREDIT, authorName: hit.authorName, authorUri: hit.authorUri, mapsUri: hit.googleMapsUri };
      session.set(a.id, shot);
      return shot;
    } catch {
      return null; // offline: free photos still show
    }
  })().finally(() => inflight.delete(a.id));
  inflight.set(a.id, job);
  return job;
}
