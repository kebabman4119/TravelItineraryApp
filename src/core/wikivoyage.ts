/**
 * Wikivoyage city guides list sights, restaurants and bars as templates
 * ({{see | name=… | lat=… | long=… | content=…}}). Travelers wrote that text,
 * so a listing that matches a place (same name, and close by when the listing
 * has coordinates) gives the card a real description, credited to Wikivoyage
 * (CC BY-SA). Pure parsing; the requests are made in src/data/sources/photos.ts.
 */
import { haversineMeters } from './geo';
import { nameMatches } from './photos';
import type { LatLng } from './types';

export interface Listing {
  type: string;
  name: string;
  alt?: string;
  location?: LatLng;
  content: string;
  /** Commons file name from the listing's image= field. */
  image?: string;
  /** Wikivoyage page the listing is on. */
  page: string;
}

const TYPES = /^(see|do|eat|drink|buy|listing|marker)$/i;

/** Pure: split a template body on top-level pipes (not inside [[…]] or {{…}}). */
function splitParams(body: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (let i = 0; i < body.length; i++) {
    const two = body.slice(i, i + 2);
    if (two === '{{' || two === '[[') {
      depth++;
      cur += two;
      i++;
    } else if ((two === '}}' || two === ']]') && depth > 0) {
      depth--;
      cur += two;
      i++;
    } else if (body[i] === '|' && depth === 0) {
      out.push(cur);
      cur = '';
    } else cur += body[i];
  }
  out.push(cur);
  return out;
}

/** Pure: wiki markup -> plain text. */
export function plainText(wikitext: string): string {
  let t = wikitext.replace(/<ref[^>]*\/>|<ref[^>]*>[\s\S]*?<\/ref>/g, '').replace(/<[^>]+>/g, '');
  for (let i = 0; i < 4 && /\{\{[^{}]*\}\}/.test(t); i++) t = t.replace(/\{\{[^{}]*\}\}/g, '');
  t = t
    .replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/\[https?:\/\/\S+\s+([^\]]+)\]/g, '$1')
    .replace(/\[https?:\/\/\S+\]/g, '')
    .replace(/'{2,}/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
  return t.replace(/\s+/g, ' ').trim();
}

/** Pure: every listing on a Wikivoyage page. */
export function parseListings(wikitext: string, page: string): Listing[] {
  const out: Listing[] = [];
  let i = 0;
  while ((i = wikitext.indexOf('{{', i)) !== -1) {
    // Find the matching "}}".
    let depth = 0;
    let j = i;
    for (; j < wikitext.length - 1; j++) {
      const two = wikitext.slice(j, j + 2);
      if (two === '{{') {
        depth++;
        j++;
      } else if (two === '}}') {
        depth--;
        j++;
        if (depth === 0) break;
      }
    }
    const body = wikitext.slice(i + 2, j - 1);
    const [head, ...rest] = splitParams(body);
    i += 2;
    if (!TYPES.test(head.trim())) continue;
    const p: Record<string, string> = {};
    for (const part of rest) {
      const eq = part.indexOf('=');
      if (eq > 0) p[part.slice(0, eq).trim().toLowerCase()] = part.slice(eq + 1).trim();
    }
    const type = head.trim().toLowerCase() === 'listing' || head.trim().toLowerCase() === 'marker' ? (p.type ?? '').toLowerCase() : head.trim().toLowerCase();
    const name = plainText(p.name ?? '');
    const content = plainText(p.content ?? p.description ?? '');
    if (!name || type === 'sleep' || type === 'go') continue;
    const lat = parseFloat(p.lat ?? ''), lng = parseFloat(p.long ?? p.lon ?? '');
    out.push({
      type,
      name,
      alt: p.alt ? plainText(p.alt) : undefined,
      location: Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : undefined,
      content,
      image: p.image ? p.image.replace(/^(File|Image):/i, '').trim() || undefined : undefined,
      page,
    });
    i = j;
  }
  return out;
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * The listing that is this place: same name and within `maxMeters` when the
 * listing has coordinates; with no coordinates, only an exact name of 6+ letters.
 */
export function matchListing(listings: Listing[], place: { name: string; location: LatLng }, maxMeters = 250): Listing | undefined {
  let best: { l: Listing; d: number } | undefined;
  for (const l of listings) {
    const named = nameMatches(place.name, l.name) || (!!l.alt && nameMatches(place.name, l.alt));
    if (!named) continue;
    if (l.location) {
      const d = haversineMeters(place.location, l.location);
      if (d <= maxMeters && (!best || d < best.d)) best = { l, d };
    } else if (!best && norm(l.name) === norm(place.name) && norm(l.name).length >= 6) best = { l, d: maxMeters };
  }
  return best?.l;
}

const wv = (params: Record<string, string>) => `https://en.wikivoyage.org/w/api.php?${new URLSearchParams({ format: 'json', formatversion: '2', origin: '*', ...params }).toString()}`;

/** Wikivoyage guide pages (the city and its districts) around a point. */
export const guidesNearUrl = (c: LatLng, radiusMeters = 10_000) =>
  wv({ action: 'query', list: 'geosearch', gscoord: `${c.lat}|${c.lng}`, gsradius: String(Math.min(10_000, radiusMeters)), gslimit: '30', gsnamespace: '0' });

export const wikitextUrl = (titles: string[]) => wv({ action: 'query', prop: 'revisions', rvprop: 'content', rvslots: 'main', titles: titles.join('|') });

export function parseGuidesNear(json: unknown): string[] {
  return ((json as { query?: { geosearch?: { title: string }[] } })?.query?.geosearch ?? []).map((g) => g.title);
}

export function parseWikitexts(json: unknown): { title: string; text: string }[] {
  const pages = (json as { query?: { pages?: { title: string; revisions?: { slots?: { main?: { content?: string } } }[] }[] } })?.query?.pages ?? [];
  return pages.flatMap((p) => {
    const text = p.revisions?.[0]?.slots?.main?.content;
    return text ? [{ title: p.title, text }] : [];
  });
}

export const pageUrl = (title: string) => `https://en.wikivoyage.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;
