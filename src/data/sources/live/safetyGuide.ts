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
 * The city's guide, or undefined when Wikivoyage has no "Stay safe" text for it.
 * Throws when Wikivoyage can't be reached, so the caller can try again later.
 */
export async function loadSafetyGuide(cityName: string, center: LatLng): Promise<SafetyGuide | undefined> {
  const near = parseGuidesNear(await fetchJson(guidesNearUrl(center), {}, 15_000));
  let titles = pickGuideTitles(near, cityName);
  if (!titles.length) titles = [cityName]; // some city pages have no coordinates; try the plain title
  const pages = parseWikitexts(await fetchJson(`${wikitextUrl(titles)}&redirects=1`, {}, 20_000));
  // Keep the city's own page first.
  pages.sort((a, b) => Number(a.title.includes('/')) - Number(b.title.includes('/')));
  if (!pages.length || /\{\{\s*(disamb|dab|disambiguation)\b/i.test(pages[0].text)) return undefined;
  const withText = pages.flatMap((p) => {
    const text = staySafeSection(p.text);
    return text ? [{ title: p.title, text }] : [];
  });
  if (!withText.length) return undefined;
  return { pages: withText };
}
