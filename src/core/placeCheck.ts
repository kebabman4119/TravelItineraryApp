/**
 * Honest "how sure are we?" for a place's details. Other planners (and AI
 * trip planners above all) send people to closed places with confident,
 * wrong opening hours. This app says where the hours came from, when someone
 * last checked them, and links to the place's own website so the user can
 * confirm. It never claims more certainty than the data has. Pure.
 */
import type { Attraction } from './types';

/** Hours checked longer ago than this (before the trip date) get a "may have changed" nudge. */
export const STALE_AFTER_YEARS = 2;

const DATE = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Pure: the OSM "last checked" date for a place's hours, if mappers recorded one ("YYYY", "YYYY-MM" or "YYYY-MM-DD"). */
export function osmCheckDate(tags: Record<string, string>): string | undefined {
  for (const k of ['check_date:opening_hours', 'opening_hours:check_date', 'check_date', 'survey:date', 'survey_date']) {
    const v = tags[k]?.trim();
    if (v && DATE.test(v)) return v;
  }
  return undefined;
}

/** Words used in names like "Café Luz (closed)". */
const CLOSED_IN_NAME = /\((?:permanently )?(?:closed|fechado|fechada|cerrado|cerrada|geschlossen|fermé|fermée|chiuso|chiusa|gesloten|zamknięte)\)/i;

/**
 * Pure: true when OpenStreetMap marks the place as closed for good, so it's
 * left out instead of being planned. `today` is "YYYY-MM-DD".
 */
export function isClosedForGood(tags: Record<string, string>, today: string): boolean {
  if (tags.disused === 'yes' || tags.abandoned === 'yes' || tags.demolished === 'yes') return true;
  const oh = tags.opening_hours?.trim().toLowerCase();
  if (oh === 'closed' || oh === 'off') return true;
  const end = tags.end_date?.trim();
  if (end && DATE.test(end) && end.slice(0, Math.min(end.length, 10)) < today.slice(0, end.length)) return true;
  const name = tags['name:en'] ?? tags.name ?? '';
  return CLOSED_IN_NAME.test(name);
}

function monthYear(d: string): string {
  const m = d.match(DATE)!;
  return m[2] ? `${MONTHS[Number(m[2]) - 1]} ${m[1]}` : m[1];
}

export interface PlaceCheck {
  /** One short line, e.g. "Hours from OpenStreetMap, checked May 2025". */
  text: string;
  /** True when the user should confirm before going (unknown, old or unchecked hours). */
  confirm: boolean;
  /** The place's own website, when known. */
  website?: string;
}

/**
 * What the app knows about a place's hours and how fresh it is. Public spaces
 * with no gate (squares, viewpoints) need no line. `tripDate` is "YYYY-MM-DD".
 */
export function placeCheck(a: Attraction, tripDate: string): PlaceCheck | undefined {
  const website = safeWebsite(a.website);
  if (a.hours.alwaysOpen && !a.hours.unknown) return website ? { text: 'Open space, no set hours', confirm: false, website } : undefined;
  if (a.hours.unknown) {
    return {
      text: a.hours.weekly ? 'Hours not listed, typical hours assumed. Check before you go' : 'Hours not listed. Check before you go',
      confirm: true,
      website,
    };
  }
  if (a.source.kind === 'seed') {
    return { text: a.source.verified ? 'Hours checked against the venue' : "Hours from the app's city guide. Confirm before you go", confirm: !a.source.verified, website };
  }
  const from = a.source.kind === 'osm-overpass' ? 'OpenStreetMap' : 'the source listing';
  if (!a.checkedOn) return { text: `Hours from ${from}, date of last check not recorded`, confirm: true, website };
  const checkedYear = Number(a.checkedOn.slice(0, 4));
  const tripYear = Number(tripDate.slice(0, 4));
  const stale = tripYear - checkedYear > STALE_AFTER_YEARS || (tripYear - checkedYear === STALE_AFTER_YEARS && a.checkedOn.slice(5) < tripDate.slice(5));
  return {
    text: `Hours from ${from}, checked ${monthYear(a.checkedOn)}${stale ? '. May have changed' : ''}`,
    confirm: stale,
    website,
  };
}

/** Only http(s) links are opened; anything else from map data is ignored. Bare domains get https://. */
export function safeWebsite(url: string | undefined): string | undefined {
  const u = url?.trim().split(';')[0].trim();
  if (!u) return undefined;
  if (/^https?:\/\//i.test(u)) return u;
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(u)) return `https://${u}`;
  return undefined;
}
