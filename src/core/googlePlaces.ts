/**
 * Google Places (New) as an optional photo layer, with a usage meter so the free
 * monthly allowance is never exceeded by accident. Pure logic; the network and
 * storage parts are in src/services/googlePlaces.ts.
 *
 * Google's rules this follows (developers.google.com/maps/documentation/places/web-service/policies):
 *  - Google content (names, photos, links) is NOT stored on the device; it is
 *    kept in memory for the session only. Only our own usage counters are saved.
 *  - Photos always show the author's name and a link to the photo on Google Maps,
 *    and Google-sourced content is labelled "Google Maps".
 */
import { nameMatches } from './photos';
import { haversineMeters } from './geo';
import type { Attraction } from './types';

/**
 * Free monthly usage per billable product (SKU). EDIT THESE if Google changes them.
 * Last checked 2026-12-15 on https://developers.google.com/maps/billing-and-pricing/pricing
 * (Places API New): Text Search Pro 5,000 free then $32 per 1,000; Place Details Photos
 * 1,000 free then $7 per 1,000. Usage is counted per calendar month, Pacific time.
 */
export const GOOGLE_SKUS = {
  'text-search-pro': { label: 'Place search (Text Search Pro)', freeMonthly: 5000, pricePer1000: 32 },
  'place-photos': { label: 'Place photos (Place Details Photos)', freeMonthly: 1000, pricePer1000: 7 },
  // Checked 2026-12-19 on the same page: Place Details Enterprise + Atmosphere, 1,000 free then $25 per 1,000.
  'place-details-atmosphere': { label: 'Ratings, reviews and descriptions (Place Details Enterprise + Atmosphere)', freeMonthly: 1000, pricePer1000: 25 },
} as const;
export type GoogleSku = keyof typeof GOOGLE_SKUS;
export const GOOGLE_SKU_IDS = Object.keys(GOOGLE_SKUS) as GoogleSku[];

/** The app stops calling Google at this share of the free allowance unless the user changes it. */
export const DEFAULT_CAP_SHARE = 0.85;
/** The meter turns to a warning at this share of the free allowance. */
export const WARN_SHARE = 0.8;

export interface GoogleSettings {
  /** Photos from Google even when a free photo exists. Off: Google only fills gaps (saves allowance). */
  preferGoogle: boolean;
  /**
   * Google's short editorial summary for places that have no description from a
   * free source (only a line built from map details). Missing = on.
   */
  descriptions?: boolean;
  /** The user's own stop-at limits per product (calls per month). Missing = default share of the free allowance. */
  caps: Partial<Record<GoogleSku, number>>;
}
export const DEFAULT_GOOGLE_SETTINGS: GoogleSettings = { preferGoogle: false, caps: {} };

export interface GoogleUsage {
  /** "YYYY-MM" in Pacific time, when Google's billing month rolls over. */
  month: string;
  counts: Partial<Record<GoogleSku, number>>;
}

export function billingMonth(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit' }).format(now);
  return parts.slice(0, 7);
}

export const emptyUsage = (now?: Date): GoogleUsage => ({ month: billingMonth(now), counts: {} });

/** Usage for this month: a saved record from an earlier month starts again from zero. */
export function currentUsage(saved: GoogleUsage | undefined, now?: Date): GoogleUsage {
  const month = billingMonth(now);
  return saved && saved.month === month ? { month, counts: { ...saved.counts } } : { month, counts: {} };
}

export function capFor(sku: GoogleSku, settings: GoogleSettings): number {
  const free = GOOGLE_SKUS[sku].freeMonthly;
  const own = settings.caps[sku];
  if (typeof own === 'number' && Number.isFinite(own) && own >= 0) return Math.floor(own);
  return Math.floor(free * DEFAULT_CAP_SHARE);
}

export const canSpend = (usage: GoogleUsage, sku: GoogleSku, settings: GoogleSettings) => (usage.counts[sku] ?? 0) < capFor(sku, settings);

export function recordCall(usage: GoogleUsage, sku: GoogleSku, n = 1): GoogleUsage {
  return { ...usage, counts: { ...usage.counts, [sku]: (usage.counts[sku] ?? 0) + n } };
}

export type MeterState = 'ok' | 'warn' | 'stopped';
export interface MeterRow {
  sku: GoogleSku;
  label: string;
  used: number;
  free: number;
  cap: number;
  /** Share of the free allowance used, 0 to 1 (can exceed 1 if the user raised the cap). */
  share: number;
  state: MeterState;
  /** Estimated charge so far if the allowance were exceeded (USD); 0 while within the free amount. */
  overUsd: number;
}

export function meter(usage: GoogleUsage, settings: GoogleSettings): MeterRow[] {
  return GOOGLE_SKU_IDS.map((sku) => {
    const { label, freeMonthly, pricePer1000 } = GOOGLE_SKUS[sku];
    const used = usage.counts[sku] ?? 0;
    const cap = capFor(sku, settings);
    const state: MeterState = used >= cap ? 'stopped' : used >= freeMonthly * WARN_SHARE ? 'warn' : 'ok';
    return {
      sku, label, used, free: freeMonthly, cap, share: used / freeMonthly, state,
      overUsd: Math.max(0, used - freeMonthly) * (pricePer1000 / 1000),
    };
  });
}

/** One line for compact places: the worst product's state. */
export function worstState(rows: MeterRow[]): MeterState {
  return rows.some((r) => r.state === 'stopped') ? 'stopped' : rows.some((r) => r.state === 'warn') ? 'warn' : 'ok';
}

// ---------- Requests and answers ----------

export const PLACES_SEARCH_URL = 'https://places.googleapis.com/v1/places:searchText';
export const SEARCH_FIELD_MASK = 'places.id,places.displayName,places.location,places.googleMapsUri,places.photos';
/** Key check: IDs only, which Google lists as free and unlimited. */
export const KEY_CHECK_FIELD_MASK = 'places.id';

export function searchBody(a: Pick<Attraction, 'name' | 'location'>, cityName: string) {
  return {
    textQuery: `${a.name}, ${cityName}`,
    maxResultCount: 3,
    locationBias: { circle: { center: { latitude: a.location.lat, longitude: a.location.lng }, radius: 250 } },
  };
}

export interface GooglePhoto {
  /** Resource name, e.g. "places/ChIJ.../photos/AUy...". Short-lived: never saved. */
  photoName: string;
  placeName: string;
  googleMapsUri: string;
  authorName: string;
  authorUri?: string;
}

interface SearchJson {
  places?: {
    id?: string;
    displayName?: { text?: string };
    location?: { latitude: number; longitude: number };
    googleMapsUri?: string;
    photos?: { name: string; authorAttributions?: { displayName?: string; uri?: string }[] }[];
  }[];
}

/** The first result that is really this place (same name, within 400 m) and has a photo. */
export function parseSearch(json: unknown, a: Pick<Attraction, 'name' | 'location'>): GooglePhoto | undefined {
  for (const p of (json as SearchJson)?.places ?? []) {
    const photo = p.photos?.[0];
    const name = p.displayName?.text ?? '';
    if (!photo?.name || !p.googleMapsUri) continue;
    const near = p.location ? haversineMeters(a.location, { lat: p.location.latitude, lng: p.location.longitude }) : Infinity;
    if (!nameMatches(a.name, name) || near > 400) continue;
    const author = photo.authorAttributions?.[0];
    return {
      photoName: photo.name,
      placeName: name,
      googleMapsUri: p.googleMapsUri,
      authorName: author?.displayName || 'a Google Maps contributor',
      authorUri: author?.uri,
    };
  }
  return undefined;
}

export interface GoogleMatch {
  placeId: string;
  googleMapsUri: string;
}

/** The first result that is really this place (same name, within 400 m), photo or not. */
export function matchPlace(json: unknown, a: Pick<Attraction, 'name' | 'location'>): GoogleMatch | undefined {
  for (const p of (json as SearchJson)?.places ?? []) {
    if (!p.id || !p.googleMapsUri) continue;
    const near = p.location ? haversineMeters(a.location, { lat: p.location.latitude, lng: p.location.longitude }) : Infinity;
    if (nameMatches(a.name, p.displayName?.text ?? '') && near <= 400) return { placeId: p.id, googleMapsUri: p.googleMapsUri };
  }
  return undefined;
}

/** Place Details for one place; the field mask (DETAILS_FIELD_MASK) sets what is asked and billed. */
export const placeDetailsUrl = (placeId: string) => `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`;

export function parseEditorial(json: unknown): string | undefined {
  const t = (json as { editorialSummary?: { text?: string } } | undefined)?.editorialSummary?.text?.trim();
  return t && t.length >= 15 ? t : undefined;
}

/** Asks for the photo's address as JSON instead of a redirect, so we can show it in an <Image>. */
export const photoMediaUrl = (photoName: string, maxWidthPx = 640) =>
  `https://places.googleapis.com/v1/${photoName}/media?maxWidthPx=${maxWidthPx}&skipHttpRedirect=true`;

export const GOOGLE_CREDIT = 'Google Maps';

/** "https://…" with the key removed, for any message that might be shown or logged. */
export const redactKey = (text: string, key: string) => (key ? text.split(key).join('[key hidden]') : text);

// ---------- Setup help ----------

export const KEY_STEPS = [
  'Open console.cloud.google.com and create (or pick) a project. Turn on billing for it: Google requires a card on file, but nothing is charged while you stay inside the free monthly amounts.',
  'Go to APIs & Services → Library, search for “Places API (New)” and click Enable. (Not the older “Places API”.)',
  'Go to APIs & Services → Credentials → Create credentials → API key. Copy it.',
  'Click the key, then Restrict key. Under API restrictions choose “Restrict key” and tick only Places API (New). Under Application restrictions choose Websites and add http://localhost:8081/* (for the browser version). Expo Go on a phone can’t be restricted by app, so for phone use keep the API restriction and the quota below.',
  'Set a hard daily limit so a bug or leaked key can’t run up a bill: APIs & Services → Places API (New) → Quotas & system limits → search “Text Search Pro” and “Place Details Photos” → Edit quota → set a daily limit (for example 30 per day for photos is about 900 a month).',
  'Optional but wise: Billing → Budgets & alerts → create a budget of $1 with email alerts.',
  'Paste the key into this app. It is kept only on this device, never uploaded or put in the code.',
];

// ---------- Ratings, reviews and more photos (one Place Details call per card shown) ----------

/** All billed as Place Details Enterprise + Atmosphere: one call gives ratings, reviews and the description. */
export const DETAILS_FIELD_MASK = 'rating,userRatingCount,reviewSummary,reviews,editorialSummary,googleMapsUri';

export interface GoogleReview {
  text: string;
  rating?: number;
  author: string;
  authorUri?: string;
  /** "2 months ago", as Google words it. */
  when?: string;
}

export interface GoogleDetails {
  rating?: number;
  ratingCount?: number;
  /** Google's own short description. */
  editorial?: string;
  /** "Summarized with Gemini" summary of reviews, only in some countries. */
  reviewSummary?: { text: string; disclosure: string; reviewsUri?: string; flagUri?: string };
  /** A couple of real reviews, Google's most relevant first, when there is no summary. */
  reviews: GoogleReview[];
  mapsUri?: string;
}

interface DetailsJson {
  rating?: number;
  userRatingCount?: number;
  googleMapsUri?: string;
  editorialSummary?: { text?: string };
  reviewSummary?: { text?: { text?: string }; disclosureText?: { text?: string }; reviewsUri?: string; flagContentUri?: string };
  reviews?: { rating?: number; text?: { text?: string }; originalText?: { text?: string }; relativePublishTimeDescription?: string; authorAttribution?: { displayName?: string; uri?: string } }[];
}

/** Pure: the parts of a Place Details answer the card shows. Short or very long reviews are skipped. */
export function parseDetails(json: unknown, maxReviews = 2): GoogleDetails {
  const d = (json ?? {}) as DetailsJson;
  const summaryText = d.reviewSummary?.text?.text?.trim();
  const reviews: GoogleReview[] = [];
  for (const r of d.reviews ?? []) {
    const text = (r.text?.text ?? r.originalText?.text ?? '').replace(/\s+/g, ' ').trim();
    if (text.length < 30 || reviews.length >= maxReviews) continue;
    reviews.push({ text: text.length > 260 ? `${text.slice(0, 257).replace(/\s+\S*$/, '')}…` : text, rating: r.rating, author: r.authorAttribution?.displayName || 'A Google user', authorUri: r.authorAttribution?.uri, when: r.relativePublishTimeDescription });
  }
  return {
    rating: typeof d.rating === 'number' ? d.rating : undefined,
    ratingCount: typeof d.userRatingCount === 'number' ? d.userRatingCount : undefined,
    editorial: parseEditorial(d),
    reviewSummary: summaryText
      ? { text: summaryText, disclosure: d.reviewSummary?.disclosureText?.text || 'Summarized with Gemini', reviewsUri: d.reviewSummary?.reviewsUri, flagUri: d.reviewSummary?.flagContentUri }
      : undefined,
    reviews: summaryText ? [] : reviews,
    mapsUri: d.googleMapsUri,
  };
}

/** "4.6 (12,345)" */
export function ratingLabel(rating: number | undefined, count: number | undefined): string | undefined {
  if (rating === undefined) return undefined;
  return `${rating.toFixed(1)}${count ? ` (${count.toLocaleString('en-US')})` : ''}`;
}

/** All photos of the matched place in the search answer (Google's order, which favours good shots), up to `max`. */
export function searchPhotos(json: unknown, a: Pick<Attraction, 'name' | 'location'>, max = 4): GooglePhoto[] {
  const first = parseSearch(json, a);
  if (!first) return [];
  const place = ((json as SearchJson)?.places ?? []).find((p) => p.photos?.[0]?.name === first.photoName);
  return (place?.photos ?? []).slice(0, max).map((ph) => ({
    photoName: ph.name,
    placeName: first.placeName,
    googleMapsUri: first.googleMapsUri,
    authorName: ph.authorAttributions?.[0]?.displayName || 'a Google Maps contributor',
    authorUri: ph.authorAttributions?.[0]?.uri,
  }));
}
