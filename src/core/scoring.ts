/**
 * Preference profile: a weighted score per category and per tag, updated after
 * every swipe. Pure functions; the profile is always rebuildable from the
 * interests plus the swipe log, which makes "undo" exact.
 */
import { hasRealDescription } from './describe';
import { haversineMeters } from './geo';
import { canVisitDuring } from './hours';
import { effectiveEndMinutes, toMinutes } from './time';
import type {
  Attraction,
  BudgetLevel,
  Category,
  LatLng,
  PreferenceProfile,
  SwipeDecision,
  SwipeRecord,
  TransportMode,
  TripSettings,
  VisitorStatus,
  WalkingAbility,
} from './types';

export const WEIGHTS = {
  /** Bonus for places that aren't famous landmarks. Tunable; there is deliberately no setting for it. */
  localLean: 0.8,
  /**
   * Taken off places with neither a photo nor a real description (only a line built
   * from map tags), so cards people can judge come first. Tunable.
   */
  bareCard: 1,
  /** Head start for each interest chip picked in taste setup. */
  interestChip: 2,
  like: 1,
  superlike: 2,
  dislike: -0.75,
  /** Secondary categories move by this fraction of the primary's change. */
  secondaryFactor: 0.5,
  /** Tags move by this fraction of the primary's change. */
  tagFactor: 0.5,
  /**
   * Pigeonhole protection #1: no category (or tag) can run away. With a cap of 6,
   * three likes in one category plus its chip already max it out, so other
   * categories can still compete.
   */
  min: -5,
  max: 6,
} as const;

const clamp = (v: number) => Math.max(WEIGHTS.min, Math.min(WEIGHTS.max, v));

export function createProfile(interests: Category[] = []): PreferenceProfile {
  const categoryWeights: PreferenceProfile['categoryWeights'] = {};
  for (const c of interests) categoryWeights[c] = WEIGHTS.interestChip;
  return { version: 1, categoryWeights, tagWeights: {}, swipes: [] };
}

function delta(decision: SwipeDecision): number {
  return decision === 'superlike' ? WEIGHTS.superlike : decision === 'like' ? WEIGHTS.like : WEIGHTS.dislike;
}

/** Returns a new profile with the swipe applied (and appended to the log). */
export function applySwipe(
  profile: PreferenceProfile,
  attraction: Attraction,
  decision: SwipeDecision,
  at: string = new Date().toISOString(),
): PreferenceProfile {
  const d = delta(decision);
  const categoryWeights = { ...profile.categoryWeights };
  attraction.categories.forEach((c, i) => {
    const step = i === 0 ? d : d * WEIGHTS.secondaryFactor;
    categoryWeights[c] = clamp((categoryWeights[c] ?? 0) + step);
  });
  const tagWeights = { ...profile.tagWeights };
  for (const t of attraction.tags) tagWeights[t] = clamp((tagWeights[t] ?? 0) + d * WEIGHTS.tagFactor);

  const record: SwipeRecord = { attractionId: attraction.id, decision, at };
  return { ...profile, categoryWeights, tagWeights, swipes: [...profile.swipes, record] };
}

/** Rebuild a profile from scratch. Used by undo and when loading from storage. */
export function rebuildProfile(
  interests: Category[],
  swipes: SwipeRecord[],
  byId: Map<string, Attraction>,
): PreferenceProfile {
  return swipes.reduce((p, s) => {
    const a = byId.get(s.attractionId);
    return a ? applySwipe(p, a, s.decision, s.at) : { ...p, swipes: [...p.swipes, s] };
  }, createProfile(interests));
}

export function undoLastSwipe(
  profile: PreferenceProfile,
  interests: Category[],
  byId: Map<string, Attraction>,
): PreferenceProfile {
  return rebuildProfile(interests, profile.swipes.slice(0, -1), byId);
}

export const likedIds = (p: PreferenceProfile) =>
  p.swipes.filter((s) => s.decision !== 'dislike').map((s) => s.attractionId);
export const mustDoIds = (p: PreferenceProfile) =>
  p.swipes.filter((s) => s.decision === 'superlike').map((s) => s.attractionId);

export const MIN_LIKES_TO_BUILD = 5;
export const canBuild = (p: PreferenceProfile) => likedIds(p).length >= MIN_LIKES_TO_BUILD;

// ---------------------------------------------------------------------------
// Scoring a card for the current trip
// ---------------------------------------------------------------------------

/** Comfortable walking distance from the start point, in km, before penalties kick in. */
export const WALK_RANGE_KM: Record<WalkingAbility, number> = { easy: 1.5, moderate: 3, lots: 5 };
/** Per-km penalty beyond the range. Transit makes distance cheaper. */
const DISTANCE_PENALTY: Record<TransportMode, number> = { walk: 1, 'walk+transit': 0.3 };
/** Highest cost level that is penalty-free for each budget. */
const BUDGET_CAP: Record<BudgetLevel, number> = { low: 1, medium: 2, high: 3 };

export interface ScoreContext {
  start: LatLng;
  walking: WalkingAbility;
  transport: TransportMode;
  budget: BudgetLevel;
  /** True when Open-Meteo forecasts rain in the window: indoor places get a boost. */
  rainExpected: boolean;
}

export function scoreContextFrom(s: TripSettings, rainExpected = false): ScoreContext {
  return { start: s.startPoint, walking: s.walking, transport: s.transport, budget: s.budget, rainExpected };
}

/** Estimated walking distance (straight line x 1.3) in km. */
export function walkingKm(from: LatLng, to: LatLng): number {
  return (haversineMeters(from, to) * 1.3) / 1000;
}

/** Breakdown is handy for debugging and tests; `total` is what ranking uses. */
export function scoreAttraction(profile: PreferenceProfile, a: Attraction, ctx: ScoreContext) {
  const preference = a.categories.reduce(
    (sum, c, i) => sum + (profile.categoryWeights[c] ?? 0) * (i === 0 ? 1 : WEIGHTS.secondaryFactor),
    0,
  );
  const tagSum = a.tags.reduce((sum, t) => sum + (profile.tagWeights[t] ?? 0), 0);
  const tags = Math.max(-2, Math.min(2, tagSum * 0.3));

  let weather = 0;
  if (ctx.rainExpected) weather = a.indoor ? 1.5 : -1;

  const over = a.cost - BUDGET_CAP[ctx.budget];
  const budget = over > 0 ? -1.5 * over : 0;

  const km = walkingKm(ctx.start, a.location);
  const excess = Math.max(0, km - WALK_RANGE_KM[ctx.walking]);
  const distance = -excess * DISTANCE_PENALTY[ctx.transport];

  // Built-in lean toward local places: famous ones (Wikipedia/Wikidata link, tagged 'notable') get no
  // bonus, lesser-known places get a small one, so the deck isn't only the big tourist sights.
  const localBoost = a.tags.includes('notable') ? 0 : WEIGHTS.localLean;

  const media = !a.photoUrl && !hasRealDescription(a) ? -WEIGHTS.bareCard : 0;

  return { preference, tags, weather, budget, distance, localBoost, media, total: preference + tags + weather + budget + distance + localBoost + media };
}

/**
 * Fallback for "after dark" when Open-Meteo sunset data isn't available
 * (offline, or the request failed). Local minutes since midnight.
 */
export const DUSK_MINUTES = 19 * 60;

/**
 * Drop attractions that are closed for the whole window, too far to be
 * practical, or (if the user chose to avoid flagged areas) inside an "avoid"
 * neighborhood, or inside an "avoid-after-dark" one when the visit can't happen before dusk.
 */
export function eligibleForTrip(
  a: Attraction,
  s: TripSettings,
  neighborhoodStatus?: (a: Attraction) => VisitorStatus | undefined,
  sunsetMinutes: number = DUSK_MINUTES,
): boolean {
  const window = { start: toMinutes(s.startTime), end: effectiveEndMinutes(s) };
  if (window.end - window.start < a.visitMinutes.min) return false;
  if (s.avoidFlaggedAreas !== false && neighborhoodStatus) {
    const status = neighborhoodStatus(a);
    if (status === 'avoid') return false;
    if (status === 'avoid-after-dark') {
      const daylight = { start: window.start, end: Math.min(window.end, sunsetMinutes) };
      if (!canVisitDuring(a.hours, s.date, daylight, a.visitMinutes.min)) return false;
    }
  }
  if (!canVisitDuring(a.hours, s.date, window, a.visitMinutes.min)) return false;
  // Walking-only users can't reach far-flung places and back within a short window.
  if (s.transport === 'walk') {
    const km = walkingKm(s.startPoint, a.location);
    const walkMinutesOneWay = (km / 4.5) * 60;
    if (walkMinutesOneWay * 2 + a.visitMinutes.min > window.end - window.start) return false;
  }
  return true;
}
