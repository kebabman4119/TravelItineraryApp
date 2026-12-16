/**
 * Country-level travel advice from the UK Foreign, Commonwealth & Development
 * Office (FCDO), which publishes free, machine-readable advice for almost every
 * country. This is only ever a COUNTRY-level note with a link to its source: it
 * says nothing about neighborhoods, and is never turned into a neighborhood rating.
 */

export type AdvisoryLevel = 'none' | 'parts' | 'essential-only' | 'avoid-all';

export interface CountryAdvisory {
  country: string;
  level: AdvisoryLevel;
  /** Plain-language summary of what the FCDO says. */
  summary: string;
  /** The FCDO page for the country. */
  url: string;
  /** When the FCDO last updated the page (ISO), if known. */
  updatedAt?: string;
  /** When this app fetched it (ISO). */
  fetchedAt: string;
  source: 'UK FCDO travel advice';
}

export const FCDO_INDEX_URL = 'https://www.gov.uk/foreign-travel-advice';

export const ADVISORY_DISCLAIMER =
  'This is the UK government’s advice for the whole country, not for a neighborhood. It can be out of date and your own government may say something different. Conditions change: check current advice before you go.';

const norm = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();

/** FCDO page names that aren't simply the country name. */
const SLUG_OVERRIDES: Record<string, string> = {
  'united states': 'usa',
  'united states of america': 'usa',
  'czechia': 'czech-republic',
  'south korea': 'south-korea',
  'republic of korea': 'south-korea',
};

/** Best guess at the FCDO page name for a country; the caller falls back to the FCDO's list if it's wrong. */
export function fcdoSlugGuess(country: string): string {
  const n = norm(country);
  return SLUG_OVERRIDES[n] ?? n.replace(/ /g, '-');
}

export const fcdoApiUrl = (slug: string) => `https://www.gov.uk/api/content/foreign-travel-advice/${encodeURIComponent(slug)}`;
export const fcdoPageUrl = (slug: string) => `https://www.gov.uk/foreign-travel-advice/${encodeURIComponent(slug)}`;
export const FCDO_INDEX_API_URL = 'https://www.gov.uk/api/content/foreign-travel-advice';

interface IndexChild {
  details?: { country?: { name?: string; slug?: string; synonyms?: string[] } };
}

/** Finds a country's FCDO slug in the FCDO list, by name or synonym. */
export function slugFromIndex(json: unknown, country: string): string | undefined {
  const children = (json as { links?: { children?: IndexChild[] } })?.links?.children;
  if (!Array.isArray(children)) return undefined;
  const want = norm(country);
  for (const c of children) {
    const info = c.details?.country;
    if (!info?.slug) continue;
    if (norm(info.name ?? '') === want || (info.synonyms ?? []).some((s) => norm(s) === want)) return info.slug;
  }
  return undefined;
}

const SUMMARY: Record<string, { level: AdvisoryLevel; text: string }> = {
  avoid_all_travel_to_whole_country: { level: 'avoid-all', text: 'The UK government advises against all travel to the whole country.' },
  avoid_all_but_essential_travel_to_whole_country: { level: 'essential-only', text: 'The UK government advises against all but essential travel to the whole country.' },
  avoid_all_travel_to_parts: { level: 'parts', text: 'The UK government advises against all travel to parts of the country.' },
  avoid_all_but_essential_travel_to_parts: { level: 'parts', text: 'The UK government advises against all but essential travel to parts of the country.' },
};

const SEVERITY: AdvisoryLevel[] = ['none', 'parts', 'essential-only', 'avoid-all'];

/** Reads an FCDO page. Returns undefined if the data doesn't look like an FCDO travel advice page. */
export function parseFcdo(json: unknown, slug: string, countryFallback: string, now = new Date()): CountryAdvisory | undefined {
  const d = (json as { details?: { alert_status?: unknown; country?: { name?: string }; updated_at?: string } })?.details;
  if (!d || !Array.isArray(d.alert_status)) return undefined;
  const statuses = d.alert_status.filter((s): s is string => typeof s === 'string');
  const known = statuses.map((s) => SUMMARY[s]).filter(Boolean);
  const unknownStatus = statuses.length > known.length;
  let level: AdvisoryLevel = 'none';
  let summary = 'The UK government does not advise against travel to this country. Its page still lists safety and security risks worth reading.';
  if (known.length) {
    const worst = known.reduce((a, b) => (SEVERITY.indexOf(b.level) > SEVERITY.indexOf(a.level) ? b : a));
    level = worst.level;
    summary = known.map((k) => k.text).join(' ');
  } else if (unknownStatus) {
    level = 'parts';
    summary = 'The UK government has a travel warning for this country. Open its page for the details.';
  }
  return {
    country: d.country?.name ?? countryFallback,
    level,
    summary,
    url: fcdoPageUrl(slug),
    updatedAt: typeof d.updated_at === 'string' ? d.updated_at : undefined,
    fetchedAt: now.toISOString(),
    source: 'UK FCDO travel advice',
  };
}

export const ADVISORY_MAX_AGE_DAYS = 7;
export const advisoryIsFresh = (a: CountryAdvisory, now = Date.now()) => now - Date.parse(a.fetchedAt) < ADVISORY_MAX_AGE_DAYS * 86_400_000;
