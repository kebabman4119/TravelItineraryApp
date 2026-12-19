import { rankDeck } from '../src/core/deck';
import { markTouristy, parseWikidataFame, TOURISTY, wikidataFameUrl } from '../src/core/fame';
import { createProfile, scoreAttraction, WEIGHTS, type ScoreContext } from '../src/core/scoring';
import type { Attraction, Category } from '../src/core/types';
import { applyMedia } from '../src/data/sources/photos';

function make(id: string, categories: Category[], extra: Partial<Attraction> = {}): Attraction {
  return {
    id: `t:${id}`, destinationId: 't', name: id, categories, tags: [], description: 'Test.',
    location: { lat: 0, lng: 0 }, visitMinutes: { typical: 60, min: 30, max: 90 }, cost: 1, indoor: false,
    hours: { alwaysOpen: true }, source: { kind: 'seed', verified: false }, ...extra,
  };
}
const ctx: ScoreContext = { start: { lat: 0, lng: 0 }, walking: 'moderate', transport: 'walk', budget: 'medium', rainExpected: false };

describe('fame from Wikidata', () => {
  it('asks for sitelinks of up to 40 items at once', () => {
    const u = new URL(wikidataFameUrl(['Q1', 'Q2']));
    expect(u.searchParams.get('ids')).toBe('Q1|Q2');
    expect(u.searchParams.get('props')).toBe('sitelinks');
  });
  it('counts Wikipedia languages only', () => {
    const got = parseWikidataFame({
      entities: {
        Q10285: { sitelinks: { enwiki: {}, itwiki: {}, frwiki: {}, commonswiki: {}, enwikivoyage: {}, specieswiki: {} } },
        Q9: { sitelinks: {} },
        Q404: { missing: '' },
      },
    });
    expect(got.get('Q10285')).toBe(3);
    expect(got.get('Q9')).toBe(0);
    expect(got.has('Q404')).toBe(false);
  });
});

describe('touristy places', () => {
  it('marks very famous places, and each city\'s best known ones', () => {
    const city = [
      make('colosseum', ['history'], { fame: 140 }),
      ...Array.from({ length: 10 }, (_, i) => make(`church${i}`, ['architecture'], { fame: 12 + i })),
      make('small', ['art'], { fame: 9 }),
      make('cafe', ['food']),
    ];
    const marked = markTouristy(city);
    const touristy = marked.filter((a) => a.touristy).map((a) => a.name);
    expect(touristy).toContain('colosseum');
    expect(touristy).toHaveLength(TOURISTY.topPerCity);
    expect(touristy).not.toContain('church0');
    expect(marked.find((a) => a.name === 'small')!.touristy).toBeUndefined();
    expect(marked.find((a) => a.name === 'cafe')).toBe(city[city.length - 1]); // untouched
  });
  it('a small city with nothing well known has no touristy places', () => {
    expect(markTouristy([make('a', ['art'], { fame: 4 }), make('b', ['art'])]).some((a) => a.touristy)).toBe(false);
  });
  it('found fame is applied and marks the place', () => {
    const [a] = applyMedia([make('tower', ['history'], { wikidata: 'Q1' })], { 't:tower': { fame: 60 } });
    expect(a.fame).toBe(60);
    expect(a.touristy).toBe(true);
  });
});

describe('deck order', () => {
  it('shows touristy places first, then local ones', () => {
    const p = createProfile(['food']);
    const cards = [
      make('bistro', ['food']),
      make('bakery', ['food']),
      make('cathedral', ['architecture'], { fame: 60, touristy: true }),
      make('castle', ['history'], { fame: 40, touristy: true }),
      make('bookshop', ['shopping']),
    ];
    const order = rankDeck(cards, p, ctx, { swipedCount: 0 }).map((r) => r.attraction.name);
    expect(order.slice(0, 2).sort()).toEqual(['castle', 'cathedral']);
    expect(order.slice(2)).toHaveLength(3);
  });
  it('the most famous sight leads among equals', () => {
    const p = createProfile([]);
    const order = rankDeck(
      [make('chapel', ['history'], { fame: 26, touristy: true }), make('colosseum', ['history'], { fame: 140, touristy: true })],
      p, ctx, { swipedCount: 0, varietyEvery: 0 },
    ).map((r) => r.attraction.name);
    expect(order[0]).toBe('colosseum');
    expect(scoreAttraction(p, make('x', ['art'], { fame: 200 }), ctx).fame).toBe(WEIGHTS.fame);
  });
  it('variety picks stay within the touristy group while it lasts', () => {
    const p = createProfile(['history']);
    const famous = (['history', 'history', 'history', 'history', 'art', 'museums'] as Category[]).map((c, i) => make(`f${i}`, [c], { fame: 50, touristy: true }));
    const local = [make('l0', ['food']), make('l1', ['nightlife'])];
    const order = rankDeck([...local, ...famous], p, ctx, { swipedCount: 0 }).map((r) => r.attraction.name);
    expect(order.slice(0, 6).every((n) => n.startsWith('f'))).toBe(true);
  });
});
