/**
 * Photos for any city's attractions, from Wikipedia (free, keyless). Places that
 * already have a photo keep it; for the rest we look for a Wikipedia article
 * with the same name right next to the place. Nothing matches? The card keeps
 * its category illustration. Results are saved on the device so they work offline.
 */
import { geosearchUrl, parseGeosearch, type PhotoHit } from '../../core/photos';
import type { Attraction } from '../../core/types';
import { fetchJson } from '../../services/http';
import { loadJson, saveJson } from '../../services/storage';

interface PhotoCache {
  fetchedAt: string;
  found: Record<string, PhotoHit>;
  /** Ids already looked up (hit or miss), so a miss isn't retried on every launch. */
  tried: string[];
}

const key = (destinationId: string) => `photos:${destinationId}`;
const RETRY_AFTER_DAYS = 30;
const MAX_LOOKUPS = 60;
const PARALLEL = 4;

type Listener = (destinationId: string) => void;
const listeners = new Set<Listener>();
const running = new Map<string, Promise<void>>();
export const subscribePhotoUpdates = (fn: Listener) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
export const isFindingPhotos = (id: string) => running.has(id);
export const waitForPhotos = (id: string) => running.get(id) ?? Promise.resolve();
export function resetPhotoSession() {
  attempted.clear();
}
const attempted = new Set<string>();

/** Pure: put known photos onto attractions that have none. */
export function applyPhotos(attractions: Attraction[], found: Record<string, PhotoHit>): Attraction[] {
  return attractions.map((a) => {
    const p = found[a.id];
    return a.photoUrl || !p ? a : { ...a, photoUrl: p.url, photoCredit: p.credit, photoPage: p.page };
  });
}

/** Saved photos applied now; a background lookup fills in the rest (see `subscribePhotoUpdates`). */
export async function withPhotos(destinationId: string, attractions: Attraction[]): Promise<Attraction[]> {
  const cache = await loadJson<PhotoCache>(key(destinationId));
  const missing = attractions.filter((a) => !a.photoUrl && !cache?.found[a.id]);
  const stale = !cache || Date.now() - Date.parse(cache.fetchedAt) > RETRY_AFTER_DAYS * 86_400_000;
  const todo = missing.filter((a) => stale || !cache!.tried.includes(a.id));
  if (todo.length && !running.has(destinationId) && !attempted.has(destinationId)) {
    attempted.add(destinationId);
    const job = lookup(destinationId, todo, stale ? undefined : cache)
      .catch(() => undefined)
      .finally(() => {
        running.delete(destinationId);
        listeners.forEach((fn) => fn(destinationId));
      });
    running.set(destinationId, job);
  }
  return applyPhotos(attractions, cache?.found ?? {});
}

async function lookup(destinationId: string, todo: Attraction[], base?: PhotoCache): Promise<void> {
  const cache: PhotoCache = base ?? { fetchedAt: new Date().toISOString(), found: {}, tried: [] };
  const queue = todo.slice(0, MAX_LOOKUPS);
  let failures = 0;
  const worker = async () => {
    for (let a = queue.shift(); a; a = queue.shift()) {
      try {
        const json = await fetchJson(geosearchUrl(a.location.lat, a.location.lng), {}, 12_000);
        const hit = parseGeosearch(json, a.name);
        if (hit) cache.found[a.id] = hit;
        cache.tried.push(a.id);
      } catch {
        // Offline or busy: leave it for next time rather than recording a miss.
        failures++;
        if (failures > 6) queue.length = 0;
      }
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  await saveJson(key(destinationId), cache);
}
