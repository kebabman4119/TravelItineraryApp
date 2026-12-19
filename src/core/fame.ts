/**
 * How famous a place is, and which places count as "touristy" (the big sights
 * most visitors go to). Fame is the number of Wikipedia language editions with
 * an article on the place, read from its Wikidata item: the Colosseum has ~140,
 * a small local museum a handful. Touristy cards come first in the swipe deck
 * and wear a "Touristy" tag; lesser-known places follow.
 */
import type { Attraction } from './types';

export const TOURISTY = {
  /** Always touristy from this many Wikipedia languages up. */
  famousAt: 25,
  /** The city's best-known places also count, so smaller cities get a famous first round too. */
  topPerCity: 8,
  /** ...but only from this many languages up. */
  topMinimum: 10,
};

export function wikidataFameUrl(qids: string[]): string {
  return `https://www.wikidata.org/w/api.php?${new URLSearchParams({ action: 'wbgetentities', format: 'json', origin: '*', ids: qids.join('|'), props: 'sitelinks' }).toString()}`;
}

/** Wikimedia projects whose site ids also end in "wiki" but aren't a Wikipedia. */
const NOT_WIKIPEDIA = /^(commons|species|meta|wikidata|mediawiki|sources|outreach|wikimania|incubator|foundation|beta|test2?)wiki$/;

interface SitelinksJson {
  entities?: Record<string, { missing?: string; sitelinks?: Record<string, unknown> }>;
}

/** Pure: Wikidata id -> number of Wikipedia languages with an article on it. */
export function parseWikidataFame(json: unknown): Map<string, number> {
  const out = new Map<string, number>();
  for (const [id, e] of Object.entries((json as SitelinksJson)?.entities ?? {})) {
    if (e.missing !== undefined) continue;
    out.set(id, Object.keys(e.sitelinks ?? {}).filter((k) => /wiki$/.test(k) && !NOT_WIKIPEDIA.test(k)).length);
  }
  return out;
}

/** Pure: mark the city's touristy places (see TOURISTY). Untouched objects are returned as they are. */
export function markTouristy(attractions: Attraction[]): Attraction[] {
  const top = new Set(
    attractions
      .filter((a) => (a.fame ?? 0) >= TOURISTY.topMinimum)
      .sort((x, y) => (y.fame ?? 0) - (x.fame ?? 0))
      .slice(0, TOURISTY.topPerCity)
      .map((a) => a.id),
  );
  return attractions.map((a) => {
    const touristy = (a.fame ?? 0) >= TOURISTY.famousAt || top.has(a.id);
    return touristy === !!a.touristy ? a : { ...a, touristy: touristy || undefined };
  });
}
