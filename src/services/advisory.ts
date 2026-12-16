/**
 * Fetches the UK FCDO's country travel advice (free, no key) and keeps the last
 * answer on the device so it still shows offline. The United Kingdom itself has
 * no FCDO page; for it (or if the lookup fails) the user gets a plain note.
 */
import {
  advisoryIsFresh, fcdoApiUrl, fcdoSlugGuess, FCDO_INDEX_API_URL, parseFcdo, slugFromIndex, type CountryAdvisory,
} from '../core/advisory';
import { fetchJson } from './http';
import { loadJson, saveJson } from './storage';

const key = (country: string) => `advisory:${fcdoSlugGuess(country)}`;

export type AdvisoryResult =
  | { state: 'ok'; advisory: CountryAdvisory; stale: boolean }
  | { state: 'unavailable'; reason: string };

async function fetchFresh(country: string): Promise<CountryAdvisory> {
  let slug = fcdoSlugGuess(country);
  let page: unknown;
  try {
    page = await fetchJson(fcdoApiUrl(slug), {}, 15_000);
  } catch {
    // The guessed page name was wrong (or the page is missing): look the country up in the FCDO's list.
    const found = slugFromIndex(await fetchJson(FCDO_INDEX_API_URL, {}, 20_000), country);
    if (!found) throw new Error(`the UK government has no travel advice page for ${country}`);
    slug = found;
    page = await fetchJson(fcdoApiUrl(slug), {}, 15_000);
  }
  const parsed = parseFcdo(page, slug, country);
  if (!parsed) throw new Error('the UK government page was not in the expected format');
  return parsed;
}

export async function loadAdvisory(country: string): Promise<AdvisoryResult> {
  if (!country.trim()) return { state: 'unavailable', reason: 'No country is known for this city.' };
  const saved = await loadJson<CountryAdvisory>(key(country));
  if (saved && advisoryIsFresh(saved)) return { state: 'ok', advisory: saved, stale: false };
  try {
    const advisory = await fetchFresh(country);
    await saveJson(key(country), advisory);
    return { state: 'ok', advisory, stale: false };
  } catch (e) {
    if (saved) return { state: 'ok', advisory: saved, stale: true };
    return { state: 'unavailable', reason: (e as Error).message };
  }
}
