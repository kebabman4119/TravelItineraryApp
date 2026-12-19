/**
 * Searching for an address to start (or end) the day from. Pure helpers around
 * Nominatim results: build the query (kept inside the city's area), read the
 * answer, and turn a pick into a start point. No React, no network.
 */
import { inBBox } from './geo';
import type { BBox, LatLng, PresetPoint } from './types';

export interface AddressResult {
  /** Short name for a chip, e.g. "12 Rua das Flores, Baixa". */
  name: string;
  /** Full address line for the result list. */
  full: string;
  location: LatLng;
}

/** A search box around the city, a little wider than its bbox so edge addresses still match. */
export function viewboxFor(bbox: BBox, pad = 0.15): string {
  const [w, s, e, n] = bbox;
  const dx = (e - w) * pad;
  const dy = (n - s) * pad;
  return [w - dx, n + dy, e + dx, s - dy].map((x) => x.toFixed(5)).join(',');
}

export function addressSearchUrl(base: string, query: string, bbox: BBox): string {
  const q = new URLSearchParams({
    q: query.trim(),
    format: 'jsonv2',
    limit: '6',
    addressdetails: '0',
    viewbox: viewboxFor(bbox),
    bounded: '1',
    'accept-language': 'en',
  });
  return `${base}/search?${q.toString()}`;
}

interface Row {
  lat?: string;
  lon?: string;
  name?: string;
  display_name?: string;
}

const shorten = (display: string, max = 3) => display.split(',').slice(0, max).map((s) => s.trim()).filter(Boolean).join(', ');

/** Nominatim answer -> addresses inside the (padded) city box. Bad rows are skipped. */
export function parseAddresses(json: unknown, bbox: BBox): AddressResult[] {
  if (!Array.isArray(json)) return [];
  const [w, s, e, n] = bbox;
  const padded: BBox = [w - (e - w) * 0.15, s - (n - s) * 0.15, e + (e - w) * 0.15, n + (n - s) * 0.15];
  const out: AddressResult[] = [];
  const seen = new Set<string>();
  for (const r of json as Row[]) {
    const lat = Number(r.lat);
    const lng = Number(r.lon);
    if (!r.display_name || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    if (!inBBox({ lat, lng }, padded)) continue;
    const full = r.display_name;
    if (seen.has(full)) continue;
    seen.add(full);
    out.push({ name: shorten(full), full, location: { lat, lng } });
  }
  return out;
}

/** The id used for the user's own start point, so it can be replaced when they pick another. */
export const CUSTOM_START_ID = 'custom-start';
export const CUSTOM_RETURN_ID = 'custom-return';

export function customPoint(id: string, a: Pick<AddressResult, 'name' | 'location'>): PresetPoint {
  return { id, name: a.name, kind: 'landmark', location: a.location };
}
