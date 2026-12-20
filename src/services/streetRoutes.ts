/**
 * Street-following walking routes from an OSRM server with a foot profile
 * (default: the free FOSSGIS server, keyless; see config.osrmBaseUrl).
 * Routes are cached on the device, so a plan keeps its street geometry offline.
 */
import type { LatLng } from '../core/types';
import { streetKey, type StreetLeg } from '../core/streetRoutes';
import { config } from './config';
import { fetchJson } from './http';
import { loadJson, saveJson, StorageKeys } from './storage';

export function routeUrl(points: LatLng[], base = config.osrmBaseUrl): string {
  const coords = points.map((p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`).join(';');
  return `${base.replace(/\/$/, '')}/route/v1/driving/${coords}?overview=full&geometries=geojson&steps=false&alternatives=false`;
}

interface OsrmResponse {
  code?: string;
  routes?: { distance: number; duration: number; geometry?: { coordinates?: [number, number][] } }[];
}

/** Pure: an OSRM route response -> StreetLeg, or undefined if it holds no usable route. */
export function parseOsrmRoute(json: unknown): StreetLeg | undefined {
  const r = (json as OsrmResponse)?.routes?.[0];
  const coords = r?.geometry?.coordinates;
  if ((json as OsrmResponse)?.code !== 'Ok' || !r || !coords || coords.length < 2) return undefined;
  if (!(r.distance >= 0) || !(r.duration >= 0)) return undefined;
  return {
    distanceMeters: r.distance,
    durationMinutes: r.duration / 60,
    geometry: coords.map(([lng, lat]) => ({ lat, lng })),
  };
}

/** Pure: thin a long path to at most `max` points (always keeping both ends) so saved plans stay small. */
export function thin(path: LatLng[], max = 120): LatLng[] {
  if (path.length <= max) return path;
  const out: LatLng[] = [];
  for (let i = 0; i < max - 1; i++) out.push(path[Math.round((i * (path.length - 1)) / (max - 1))]);
  out.push(path[path.length - 1]);
  return out;
}

/** One street route through the points, or throws a readable Error. */
export const STREET_RETRY = { waitsMs: [900, 2500] };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * The free routing server sometimes answers "busy" (429/5xx) or times out when several
 * requests arrive together. Those are retried after a short wait; "no route" is a real
 * answer and is not retried.
 */
export async function fetchStreetRoute(points: LatLng[], base = config.osrmBaseUrl): Promise<StreetLeg> {
  for (let attempt = 0; ; attempt++) {
    let json: unknown;
    try {
      json = await fetchJson(routeUrl(points, base), {}, 12_000);
    } catch (e) {
      const wait = STREET_RETRY.waitsMs[attempt];
      if (wait === undefined) throw e;
      await sleep(wait);
      continue;
    }
    const leg = parseOsrmRoute(json);
    if (!leg) throw new Error(`no route found (${(json as OsrmResponse)?.code ?? 'no answer'})`);
    return { ...leg, geometry: thin(leg.geometry) };
  }
}

const MAX_SAVED = 400;

export async function loadSavedStreetRoutes(): Promise<Map<string, StreetLeg>> {
  const saved = await loadJson<[string, StreetLeg][]>(StorageKeys.streetRoutes);
  return new Map(Array.isArray(saved) ? saved : []);
}

/** Keeps the newest MAX_SAVED routes. */
export async function saveStreetRoutes(routes: ReadonlyMap<string, StreetLeg>): Promise<void> {
  await saveJson(StorageKeys.streetRoutes, [...routes].slice(-MAX_SAVED));
}

export { streetKey };
