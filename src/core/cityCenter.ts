/**
 * A search result's coordinates are not always the middle of town (for a big
 * administrative area they can be well off). The city's Wikidata item usually
 * carries the coordinates people think of as "the center". Pure helpers.
 */
import { haversineMeters } from './geo';
import type { BBox, LatLng } from './types';
import { inBBox } from './geo';

export const wikidataCoordUrl = (qid: string) =>
  `https://www.wikidata.org/w/api.php?${new URLSearchParams({ action: 'wbgetclaims', entity: qid, property: 'P625', format: 'json', origin: '*' }).toString()}`;

interface ClaimsJson {
  claims?: { P625?: { mainsnak?: { datavalue?: { value?: { latitude?: number; longitude?: number } } } }[] };
}

export function parseWikidataCoord(json: unknown): LatLng | undefined {
  const v = (json as ClaimsJson)?.claims?.P625?.[0]?.mainsnak?.datavalue?.value;
  if (!v || !Number.isFinite(v.latitude) || !Number.isFinite(v.longitude)) return undefined;
  return { lat: v.latitude as number, lng: v.longitude as number };
}

/** How far the Wikidata point may be from the search result and still be trusted. */
export const MAX_CENTER_SHIFT_METERS = 15_000;

/**
 * Use the Wikidata point only if it lies inside the city's own box and not absurdly far from
 * the search result (a wrong item or a typo must not move the city to another place).
 */
export function chooseCenter(searchCenter: LatLng, bbox: BBox, wikidata?: LatLng): LatLng {
  if (!wikidata) return searchCenter;
  if (!inBBox(wikidata, bbox)) return searchCenter;
  if (haversineMeters(searchCenter, wikidata) > MAX_CENTER_SHIFT_METERS) return searchCenter;
  return wikidata;
}
