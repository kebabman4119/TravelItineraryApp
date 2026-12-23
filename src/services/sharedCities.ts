/**
 * The shared city cache (Supabase, see supabase/shared-cities.sql): whoever opens
 * a city first loads it from the map servers and saves it for everyone after
 * them. Off unless a project address and key are set. Never throws: when the cache
 * is off, unreachable or paused, cities load the way they always did.
 */
import { readSharedCity, toSharedCity, type CityIdentity, type SharedCityParts } from '../core/sharedCity';
import { config } from './config';
import { fetchJson } from './http';

export const SHARED_CITY = {
  /** Layout of the shared data. Raise it when places or areas change shape. */
  version: 1,
  /** An older shared copy is used only when a live load fails. Matches the 90 days in shared-cities.sql. */
  maxAgeDays: 90,
  /** Give up on the cache after this long and load live instead. */
  readTimeoutMs: 6_000,
  saveTimeoutMs: 30_000,
};

export interface SharedCity extends SharedCityParts {
  /** ISO time the city was loaded from the map servers. */
  fetchedAt: string;
  /** Recent enough to use without trying a live load first. */
  fresh: boolean;
}

/** Undefined when the cache isn't set up. A secret key would open the whole database to every user, so it is refused. */
function server(): { url: string; headers: Record<string, string> } | undefined {
  const { supabaseUrl, supabaseKey } = config;
  if (!supabaseUrl || !supabaseKey || supabaseKey.startsWith('sb_secret_')) return undefined;
  return { url: `${supabaseUrl.replace(/\/+$/, '')}/rest/v1`, headers: { apikey: supabaseKey } };
}

export async function loadSharedCity(city: CityIdentity): Promise<SharedCity | undefined> {
  const s = server();
  if (!s) return undefined;
  try {
    const q = `id=eq.${encodeURIComponent(city.id)}&version=eq.${SHARED_CITY.version}&select=bundle,fetched_at`;
    const rows = await fetchJson<{ bundle: unknown; fetched_at: string }[]>(`${s.url}/shared_cities?${q}`, { headers: s.headers }, SHARED_CITY.readTimeoutMs);
    const parts = rows[0] && readSharedCity(rows[0].bundle, city);
    const at = Date.parse(rows[0]?.fetched_at);
    if (!parts || Number.isNaN(at)) return undefined;
    return { ...parts, fetchedAt: new Date(Math.min(at, Date.now())).toISOString(), fresh: Date.now() - at < SHARED_CITY.maxAgeDays * 86_400_000 };
  } catch {
    return undefined;
  }
}

/** Save a city this device loaded live. The server keeps whichever copy is more complete. */
export async function saveSharedCity(bundle: Parameters<typeof toSharedCity>[0]): Promise<void> {
  const s = server();
  if (!s) return;
  try {
    const body = JSON.stringify({ p_id: bundle.destination.id, p_version: SHARED_CITY.version, p_bundle: toSharedCity(bundle) });
    await fetchJson(`${s.url}/rpc/save_city`, { method: 'POST', headers: { ...s.headers, 'Content-Type': 'application/json' }, body }, SHARED_CITY.saveTimeoutMs);
  } catch {
    /* The city still works on this device; the next person to open it saves it instead. */
  }
}
