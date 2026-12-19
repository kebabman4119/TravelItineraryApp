/**
 * Deck ordering. Touristy places (the city's famous sights, see fame.ts) come
 * first; lesser-known local places follow once they have all been swiped.
 * Within each group, after every swipe the remaining cards are re-ranked by score.
 * Three guards stop the deck from pigeonholing the user into one category:
 *  1. Category weights are capped (WEIGHTS.max in scoring.ts).
 *  2. Streak damping: once STREAK_FREE cards in a row share a primary category,
 *     each further card from it loses STREAK_PENALTY points, so another
 *     category gets a turn.
 *  3. Exploration: every VARIETY_EVERY-th card (about 20%) comes from the
 *     category the user has seen least.
 */
import { scoreAttraction, type ScoreContext } from './scoring';
import type { Attraction, Category, PreferenceProfile } from './types';

export const DECK_TUNING = {
  /** 1 in 5 cards (~20%) is an exploration pick. */
  varietyEvery: 5,
  /** Cards in a row from one category before damping starts. */
  streakFree: 2,
  /** Score taken off per extra card in the streak. */
  streakPenalty: 1.5,
};
export const VARIETY_EVERY = DECK_TUNING.varietyEvery;

export interface RankOptions {
  /** How many cards have already been swiped; decides which upcoming slots are variety slots. */
  swipedCount: number;
  /** Overrides for tests. */
  varietyEvery?: number;
  streakFree?: number;
  streakPenalty?: number;
}

export interface RankedCard {
  attraction: Attraction;
  score: number;
  variety: boolean;
}

/** Stable sort by score desc, then name, so ranking is deterministic. */
function byScore(a: RankedCard, b: RankedCard) {
  return b.score - a.score || a.attraction.name.localeCompare(b.attraction.name);
}

/**
 * Orders the remaining (unswiped) attractions. Pure and deterministic.
 */
export function rankDeck(
  remaining: Attraction[],
  profile: PreferenceProfile,
  ctx: ScoreContext,
  opts: RankOptions,
  allById?: Map<string, Attraction>,
): RankedCard[] {
  const every = opts.varietyEvery ?? DECK_TUNING.varietyEvery;
  const streakFree = opts.streakFree ?? DECK_TUNING.streakFree;
  const streakPenalty = opts.streakPenalty ?? DECK_TUNING.streakPenalty;
  const pool: RankedCard[] = remaining
    .map((attraction) => ({ attraction, score: scoreAttraction(profile, attraction, ctx).total, variety: false }))
    .sort(byScore);

  // How often each primary category has been shown already.
  const exposure = new Map<Category, number>();
  for (const s of profile.swipes) {
    const c = allById?.get(s.attractionId)?.categories[0];
    if (c) exposure.set(c, (exposure.get(c) ?? 0) + 1);
  }

  // Current run of same-category cards, starting from the swipe history.
  let runCategory: Category | undefined;
  let runLength = 0;
  for (const s of profile.swipes) {
    const c = allById?.get(s.attractionId)?.categories[0];
    if (!c) continue;
    if (c === runCategory) runLength += 1;
    else {
      runCategory = c;
      runLength = 1;
    }
  }
  const damped = (card: RankedCard) =>
    card.attraction.categories[0] === runCategory && runLength >= streakFree
      ? card.score - streakPenalty * (runLength - streakFree + 1)
      : card.score;

  const out: RankedCard[] = [];
  let position = opts.swipedCount;
  while (pool.length) {
    position += 1;
    // Famous sights first: only once none is left do the local places get a turn.
    const touristyLeft = pool.some((c) => c.attraction.touristy);
    const group = touristyLeft ? pool.filter((c) => c.attraction.touristy) : pool;
    const isVarietySlot = every > 0 && position % every === 0 && group.length > 1;
    let idx = 0;
    if (isVarietySlot) {
      idx = pickVariety(group, exposure, profile);
    } else {
      for (let i = 1; i < group.length; i++) if (damped(group[i]) > damped(group[idx])) idx = i;
    }
    const [card] = pool.splice(pool.indexOf(group[idx]), 1);
    const picked = { ...card, variety: isVarietySlot && idx !== 0 };
    out.push(picked);
    const c = picked.attraction.categories[0];
    exposure.set(c, (exposure.get(c) ?? 0) + 1);
    if (c === runCategory) runLength += 1;
    else {
      runCategory = c;
      runLength = 1;
    }
  }
  return out;
}

/**
 * Variety pick: among the lower-ranked half of the pool, the card whose primary
 * category has been shown least (ties: lower preference weight, then higher score).
 */
function pickVariety(pool: RankedCard[], exposure: Map<Category, number>, profile: PreferenceProfile): number {
  const from = Math.max(1, Math.floor(pool.length / 2));
  let best = from;
  for (let i = from; i < pool.length; i++) {
    const c = pool[i].attraction.categories[0];
    const b = pool[best].attraction.categories[0];
    const ec = exposure.get(c) ?? 0;
    const eb = exposure.get(b) ?? 0;
    if (ec < eb) best = i;
    else if (ec === eb) {
      const wc = profile.categoryWeights[c] ?? 0;
      const wb = profile.categoryWeights[b] ?? 0;
      if (wc < wb) best = i;
    }
  }
  return best;
}

/**
 * Pure: when the deck is re-ranked without a swipe (photos or texts arrived in
 * the background), the card already on screen stays on top.
 */
export function keepTop(ranked: RankedCard[], shown: { id: string; swipes: number } | undefined, swipes: number): RankedCard[] {
  if (!shown || shown.swipes !== swipes || ranked[0]?.attraction.id === shown.id) return ranked;
  const i = ranked.findIndex((c) => c.attraction.id === shown.id);
  if (i < 0) return ranked;
  return [ranked[i], ...ranked.slice(0, i), ...ranked.slice(i + 1)];
}
