/** Address search with Nominatim (keyless). Only runs when the user presses Search: at most one request a second. */
import { addressSearchUrl, parseAddresses, type AddressResult } from '../core/address';
import type { BBox } from '../core/types';
import { config } from './config';
import { fetchJson } from './http';

export async function searchAddresses(query: string, bbox: BBox): Promise<AddressResult[]> {
  const q = query.trim();
  if (q.length < 3) return [];
  return parseAddresses(await fetchJson(addressSearchUrl(config.nominatimUrl, q, bbox), {}, 15_000), bbox);
}
