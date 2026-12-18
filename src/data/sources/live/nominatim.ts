/**
 * City search with OpenStreetMap Nominatim (keyless).
 * Usage policy (https://operations.osmfoundation.org/policies/nominatim/):
 * at most 1 request per second and no search-as-you-type, so the setup screen
 * only searches when the user presses Search.
 */
import type { BBox, LatLng } from '../../../core/types';
import { config } from '../../../services/config';
import { fetchJson } from '../../../services/http';

export interface CityResult {
  /** App destination id, e.g. "osm-r5400890". */
  id: string;
  /** OSM element, e.g. "relation/5400890". */
  osmRef: string;
  name: string;
  country: string;
  /** "Porto, Portugal" style label for the result list. */
  label: string;
  center: LatLng;
  bbox: BBox;
  /** OSM place type: city, town, village... */
  placeType: string;
  /** "en:Porto" style Wikipedia tag, if Nominatim has one. */
  wikipedia?: string;
  /** Wikidata item, e.g. "Q23436"; its coordinates are usually the city's real center. */
  wikidata?: string;
}

export function searchUrl(query: string): string {
  const q = new URLSearchParams({
    q: query,
    format: 'jsonv2',
    addressdetails: '1',
    extratags: '1',
    limit: '8',
    featureType: 'settlement',
    'accept-language': 'en',
  });
  return `${config.nominatimUrl}/search?${q.toString()}`;
}

interface NominatimPlace {
  osm_type?: string;
  osm_id?: number;
  lat?: string;
  lon?: string;
  name?: string;
  display_name?: string;
  boundingbox?: string[];
  addresstype?: string;
  type?: string;
  address?: Record<string, string>;
  extratags?: Record<string, string> | null;
}

/** Pure: Nominatim jsonv2 results -> CityResult[] (deduplicated, bad rows skipped). */
export function parseSearch(json: unknown): CityResult[] {
  if (!Array.isArray(json)) return [];
  const out: CityResult[] = [];
  const seen = new Set<string>();
  for (const r of json as NominatimPlace[]) {
    if (!r.osm_type || r.osm_id == null || r.lat == null || r.lon == null) continue;
    const id = `osm-${r.osm_type[0]}${r.osm_id}`;
    if (seen.has(id)) continue;
    const a = r.address ?? {};
    const name = r.name || a.city || a.town || a.village || a.municipality || r.display_name?.split(',')[0];
    if (!name) continue;
    const country = a.country ?? '';
    const region = a.state ?? a.province ?? a.region ?? a.county;
    const label = [name, region !== name ? region : undefined, country].filter(Boolean).join(', ');
    const lat = Number(r.lat);
    const lng = Number(r.lon);
    const b = (r.boundingbox ?? []).map(Number);
    const bbox: BBox = b.length === 4 && b.every(Number.isFinite) ? [b[2], b[0], b[3], b[1]] : [lng - 0.05, lat - 0.05, lng + 0.05, lat + 0.05];
    seen.add(id);
    out.push({
      id,
      osmRef: `${r.osm_type}/${r.osm_id}`,
      name,
      country,
      label,
      center: { lat, lng },
      bbox,
      placeType: r.addresstype ?? r.type ?? 'place',
      wikipedia: r.extratags?.wikipedia,
      wikidata: /^Q\d+$/.test(r.extratags?.wikidata ?? '') ? r.extratags?.wikidata : undefined,
    });
  }
  return out;
}

export async function searchCities(query: string): Promise<CityResult[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  return parseSearch(await fetchJson(searchUrl(q), {}, 15_000));
}
