/**
 * Loads a city's Wikivoyage "Stay safe" text (the city page plus district pages
 * near the center) for src/core/safetyGuide.ts. Two small requests per city.
 */
import { guidesNearUrl, parseGuidesNear, parseWikitexts, wikitextUrl } from '../../../core/wikivoyage';
import { staySafeSection, type SafetyGuide } from '../../../core/safetyGuide';
import type { LatLng } from '../../../core/types';
import { fetchJson } from '../../../services/http';

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** Pure: which nearby Wikivoyage pages are the city's own guide and its districts. */
export function pickGuideTitles(titles: string[], cityName: string, maxDistricts = 6): string[] {
  const n = norm(cityName);
  const pages = titles.filter((t) => !t.includes('/'));
  const main = pages.find((t) => norm(t) === n) ?? pages.find((t) => norm(t).startsWith(`${n} (`));
  if (!main) return [];
  const districts = titles.filter((t) => t.startsWith(`${main}/`)).slice(0, maxDistricts);
  return [main, ...districts];
}

/**
 * Pure: pages to fetch. The city's own guide and "City/District" sub-pages come
 * first, then other nearby pages: many cities' districts have their own names
 * (Chicago's "Loop", "Near West Side of Chicago"), which only the page text can
 * tie to the city. `keepDistricts` drops the ones that turn out unrelated.
 */
export function candidateTitles(titles: string[], cityName: string, maxDistricts = 8): string[] {
  const own = pickGuideTitles(titles, cityName, maxDistricts);
  if (!own.length) return own;
  const others = titles.filter((t) => !own.includes(t) && !t.includes('/'));
  return [...own, ...others].slice(0, maxDistricts + 1);
}

const partOf = (text: string) => /\{\{\s*IsPartOf\s*\|\s*([^}|]+?)\s*[}|]/i.exec(text)?.[1].replace(/_/g, ' ');

/** Pure: the city's page plus the pages Wikivoyage files under it (sub-pages, or `{{IsPartOf|City}}`). */
export function keepDistricts<T extends { title: string; text: string }>(pages: T[], main: string): T[] {
  const n = norm(main);
  return pages.filter((p) => norm(p.title) === n || p.title.startsWith(`${main}/`) || norm(partOf(p.text) ?? '') === n);
}

/**
 * The city's guide, or undefined when Wikivoyage has no "Stay safe" text for it.
 * Throws when Wikivoyage can't be reached, so the caller can try again later.
 */
export async function loadSafetyGuide(cityName: string, center: LatLng): Promise<SafetyGuide | undefined> {
  const near = parseGuidesNear(await fetchJson(guidesNearUrl(center), {}, 15_000));
  let titles = candidateTitles(near, cityName);
  if (!titles.length) titles = [cityName]; // some city pages have no coordinates; try the plain title
  const fetched = parseWikitexts(await fetchJson(`${wikitextUrl(titles)}&redirects=1`, {}, 25_000));
  const main = fetched.find((p) => norm(p.title) === norm(titles[0]))?.title ?? titles[0];
  const pages = keepDistricts(fetched, main);
  // Keep the city's own page first.
  pages.sort((a, b) => Number(a.title !== main) - Number(b.title !== main));
  if (!pages.length || /\{\{\s*(disamb|dab|disambiguation)\b/i.test(pages[0].text)) return undefined;
  const withText = pages.flatMap((p) => {
    const text = staySafeSection(p.text);
    return text ? [{ title: p.title, text }] : [];
  });
  if (!withText.length) return undefined;
  return { pages: withText, main };
}
