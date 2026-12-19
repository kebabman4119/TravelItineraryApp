import { advisoryIsFresh, fcdoSlugGuess, parseFcdo, slugFromIndex } from '../src/core/advisory';
import { loadAdvisory } from '../src/services/advisory';

const page = (alert_status: unknown, extra = {}) => ({ details: { alert_status, country: { name: 'Portugal' }, updated_at: '2026-12-01T11:33:16Z', ...extra } });

describe('FCDO parsing', () => {
  it('no warnings', () => {
    const a = parseFcdo(page([]), 'portugal', 'Portugal')!;
    expect(a.level).toBe('none');
    expect(a.url).toBe('https://www.gov.uk/foreign-travel-advice/portugal');
    expect(a.updatedAt).toBe('2026-12-01T11:33:16Z');
    expect(a.summary).toMatch(/does not advise against travel/);
  });
  it('takes the most serious warning', () => {
    const a = parseFcdo(page(['avoid_all_but_essential_travel_to_parts', 'avoid_all_travel_to_whole_country']), 'x', 'X')!;
    expect(a.level).toBe('avoid-all');
    expect(parseFcdo(page(['avoid_all_travel_to_parts']), 'x', 'X')!.level).toBe('parts');
  });
  it('flags an unrecognised warning instead of saying all clear', () => {
    expect(parseFcdo(page(['something_new']), 'x', 'X')!.level).toBe('parts');
  });
  it('rejects data that is not an FCDO page', () => {
    expect(parseFcdo({}, 'x', 'X')).toBeUndefined();
    expect(parseFcdo({ details: {} }, 'x', 'X')).toBeUndefined();
    expect(parseFcdo(null, 'x', 'X')).toBeUndefined();
  });
});

describe('slugs', () => {
  it('guesses page names', () => {
    expect(fcdoSlugGuess('Portugal')).toBe('portugal');
    expect(fcdoSlugGuess('United States')).toBe('usa');
    expect(fcdoSlugGuess('Côte d’Ivoire')).toBe('cote-d-ivoire');
    expect(fcdoSlugGuess('Bosnia & Herzegovina')).toBe('bosnia-and-herzegovina');
  });
  it('finds a country in the FCDO list by name or synonym', () => {
    const idx = { links: { children: [{ details: { country: { name: 'Czech Republic', slug: 'czech-republic', synonyms: ['Czechia'] } } }, { details: { country: { name: 'Vietnam', slug: 'vietnam', synonyms: [] } } }] } };
    expect(slugFromIndex(idx, 'Czechia')).toBe('czech-republic');
    expect(slugFromIndex(idx, 'vietnam')).toBe('vietnam');
    expect(slugFromIndex(idx, 'Narnia')).toBeUndefined();
    expect(slugFromIndex({}, 'x')).toBeUndefined();
  });
  it('knows when a saved copy is old', () => {
    const now = Date.now();
    expect(advisoryIsFresh({ fetchedAt: new Date(now - 86_400_000).toISOString() } as never, now)).toBe(true);
    expect(advisoryIsFresh({ fetchedAt: new Date(now - 8 * 86_400_000).toISOString() } as never, now)).toBe(false);
  });
});

describe('loading with a cache', () => {
  const ok = (body: unknown) => ({ ok: true, status: 200, text: async () => JSON.stringify(body) });
  beforeEach(() => require('@react-native-async-storage/async-storage').clear());

  it('falls back to the index when the guessed page is missing, then caches', async () => {
    const calls: string[] = [];
    global.fetch = jest.fn(async (url: string) => {
      calls.push(String(url));
      if (String(url).endsWith('/czechia')) return { ok: false, status: 404, text: async () => '' };
      if (String(url).endsWith('/foreign-travel-advice')) return ok({ links: { children: [{ details: { country: { name: 'Czech Republic', slug: 'czech-republic', synonyms: ['Czechia'] } } }] } });
      return ok(page(['avoid_all_travel_to_parts'], { country: { name: 'Czech Republic' } }));
    }) as never;
    const r = await loadAdvisory('Czechia');
    expect(r).toMatchObject({ state: 'ok', stale: false, advisory: { level: 'parts', country: 'Czech Republic' } });
    const n = calls.length;
    await loadAdvisory('Czechia'); // served from the saved copy
    expect(calls.length).toBe(n);
  });
  it('says so plainly when nothing can be reached and nothing is saved', async () => {
    global.fetch = jest.fn(async () => { throw new Error('offline'); }) as never;
    const r = await loadAdvisory('Portugal');
    expect(r.state).toBe('unavailable');
  });
});
