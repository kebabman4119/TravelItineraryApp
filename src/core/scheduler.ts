/**
 * Itinerary generator. Pure and deterministic.
 *
 * Priority: must-dos (super likes) first, then a meal stop if the window is
 * longer than 4 hours, then places the user swapped in, then the other likes
 * by score. Each candidate is added only if the whole plan still works
 * (opening hours, end time or deadline minus buffer, a safe route). Anything
 * liked that can't be added goes on the "didn't fit" list with a reason:
 * likes are never dropped silently.
 *
 * Ordering: nearest-neighbor from the start point, then 2-opt improvement on
 * a cost of travel time + waiting + penalties (closed on arrival, running
 * late, meal far from midday of the window). Walks through neighborhoods
 * tagged interesting count a little cheaper, so routes lean through them.
 */
import { pointInArea } from './geo';
import { openIntervals, type Interval } from './hours';
import { estimateLeg, type RouteOptions } from './routing';
import { applyStreetRoute, streetKey, type StreetLeg } from './streetRoutes';
import { DUSK_MINUTES, eligibleForTrip, scoreAttraction, scoreContextFrom, walkingKm } from './scoring';
import { effectiveEndMinutes, fromMinutes, toMinutes } from './time';
import type {
  AreaGeometry,
  Attraction,
  DidNotFit,
  Itinerary,
  ItineraryStop,
  ItineraryWarning,
  LatLng,
  NeighborhoodFeature,
  PreferenceProfile,
  RouteLeg,
  TripSettings,
} from './types';

export const SCHEDULER = {
  /** Windows longer than this get a meal stop. */
  mealIfWindowOverMin: 240,
  /** The meal should start within this many minutes of the window's midpoint. */
  mealToleranceMin: 90,
  /** Meal stops are capped at this length. */
  mealMaxMin: 60,
  /** Warn when the deadline leaves less slack than this. */
  tightSlackMin: 15,
  maxTwoOptPasses: 30,
  /** Legs through neighborhoods tagged interesting count as this fraction of their minutes when ordering. */
  interestingLegDiscount: 0.85,
  /** How many meal options to try before giving up. */
  mealCandidatesToTry: 6,
  /**
   * Spare minutes kept after each stop (except the last) for queues, a coffee,
   * a photo or getting lost. Set by the trip's pace: other planners pack days
   * back to back, which is the most common complaint about them.
   */
  breatherMinutes: { easy: 20, moderate: 10, lots: 0 } as Record<TripSettings['walking'], number>,
};

/** Fallback "after dark" time when no sunset data is available. */
export const DEFAULT_SUNSET_MINUTES = DUSK_MINUTES;

export interface PlanInput {
  settings: TripSettings;
  attractions: Attraction[];
  neighborhoods: NeighborhoodFeature[];
  profile: PreferenceProfile;
  rainExpected?: boolean;
  sunsetMinutes?: number;
  /** Places the user swapped in from "didn't fit"; they jump ahead of other likes. */
  pinnedIds?: string[];
  /** Places the user removed from the plan. */
  removedIds?: string[];
  /**
   * The user's own stop order (after reordering). When set, the planner keeps
   * this order instead of optimizing it, inserts swapped-in places where they
   * cost least, and only drops stops (from the end) if the plan stops working.
   */
  manualOrder?: string[];
  /** Real walking routes by streetKey (see streetRoutes.ts). They replace the estimate for that walk. */
  streetLegs?: ReadonlyMap<string, StreetLeg>;
  now?: Date;
}

const START = '__start__';
const RETURN = '__return__';

interface SimResult {
  stops: ItineraryStop[];
  returnLeg?: RouteLeg;
  end: number;
  hardViolations: number;
  blocked: Set<string>;
  /** Stops that can't be visited at the time this order reaches them. */
  noSlot: Set<string>;
  cost: number;
}

export function buildItinerary(input: PlanInput): Itinerary {
  const { settings: s, attractions, neighborhoods, profile } = input;
  const sunset = input.sunsetMinutes ?? DEFAULT_SUNSET_MINUTES;
  const byId = new Map(attractions.map((a) => [a.id, a]));
  const statusById = new Map(neighborhoods.map((f) => [f.properties.id, f.properties]));
  const windowStart = toMinutes(s.startTime);
  const windowEnd = effectiveEndMinutes(s);
  const windowLen = windowEnd - windowStart;
  const mid = windowStart + windowLen / 2;
  const ctx = scoreContextFrom(s, !!input.rainExpected);
  const score = (a: Attraction) => scoreAttraction(profile, a, ctx).total;

  // --- Avoided areas (day vs. after dark) ---------------------------------
  const avoidOn = s.avoidFlaggedAreas !== false;
  const areas = (night: boolean): AreaGeometry[] =>
    avoidOn
      ? neighborhoods
          .filter((f) => f.properties.visitorStatus === 'avoid' || (night && f.properties.visitorStatus === 'avoid-after-dark'))
          .map((f) => f.geometry)
      : [];
  const avoidDay = areas(false);
  const avoidNight = areas(true);

  // --- Legs, cached --------------------------------------------------------
  const pointOf = (id: string): LatLng =>
    id === START ? s.startPoint : id === RETURN ? s.deadline!.returnPoint : byId.get(id)!.location;
  // Legs are cached by (from, to, day/night). Ids map to small numbers so the
  // hot loops below don't build string keys.
  const legCache = new Map<number, RouteLeg>();
  const idIndex = new Map<string, number>();
  const indexOf = (id: string) => {
    let i = idIndex.get(id);
    if (i === undefined) idIndex.set(id, (i = idIndex.size));
    return i;
  };
  const leg = (from: string, to: string, minute: number): RouteLeg => {
    const night = minute >= sunset || minute < 6 * 60;
    const key = (indexOf(from) * 65_536 + indexOf(to)) * 2 + (night ? 1 : 0);
    let l = legCache.get(key);
    if (!l) {
      const opts: RouteOptions = {
        transport: s.transport,
        walking: s.walking,
        avoid: night ? avoidNight : avoidDay,
        neighborhoods,
      };
      l = estimateLeg(from, pointOf(from), to, pointOf(to), opts);
      if (input.streetLegs?.size && l.points) l = applyStreetRoute(l, input.streetLegs.get(streetKey(l.points)), opts.avoid, neighborhoods);
      legCache.set(key, l);
    }
    return l;
  };

  // Opening intervals depend only on the place and the date: work them out once.
  const intervalCache = new Map<string, Interval[]>();
  const intervalsOf = (a: Attraction) => {
    let iv = intervalCache.get(a.id);
    if (!iv) intervalCache.set(a.id, (iv = openIntervals(a.hours, s.date)));
    return iv;
  };

  // Prefer walks through neighborhoods tagged interesting (only affects ordering, not times).
  const interesting = new Set(neighborhoods.filter((f) => f.properties.interesting).map((f) => f.properties.id));
  const legCost = (l: RouteLeg) =>
    l.mode === 'walk' && l.viaNeighborhoodIds?.some((id) => interesting.has(id))
      ? l.durationMinutes * SCHEDULER.interestingLegDiscount
      : l.durationMinutes;

  // --- Simulation of one ordered plan -------------------------------------
  const simulate = (order: string[], mealId?: string): SimResult => {
    let t = windowStart;
    let prev = START;
    let hard = 0;
    let travel = 0;
    let waiting = 0;
    let soft = 0;
    const blocked = new Set<string>();
    const noSlot = new Set<string>();
    const stops: ItineraryStop[] = [];
    const mustSet = new Set(mustIds);
    const breather = SCHEDULER.breatherMinutes[s.walking] ?? 0;

    for (const [i, id] of order.entries()) {
      const a = byId.get(id)!;
      const l = leg(prev, id, t);
      if (l.blocked) {
        hard += 1;
        blocked.add(id);
      }
      travel += legCost(l);
      const arrive = t + l.durationMinutes;
      const isMeal = id === mealId;
      const visit = isMeal ? Math.min(a.visitMinutes.typical, SCHEDULER.mealMaxMin) : a.visitMinutes.typical;

      let start = arrive;
      const iv = intervalsOf(a).find((i) => Math.max(arrive, i.start) + visit <= i.end);
      if (iv) start = Math.max(arrive, iv.start);
      else {
        hard += 1; // closed on arrival and no later slot today
        noSlot.add(id);
      }
      waiting += start - arrive;

      if (isMeal) soft += Math.max(0, Math.abs(start - mid) - SCHEDULER.mealToleranceMin) * 3;

      const spare = i < order.length - 1 ? breather : 0;
      const depart = start + visit + spare;
      stops.push({
        attractionId: id,
        arrive: fromMinutes(arrive),
        start: fromMinutes(start),
        depart: fromMinutes(depart),
        waitMinutes: start - arrive,
        visitMinutes: visit,
        spareMinutes: spare,
        legIn: l,
        mustDo: mustSet.has(id),
        isMealStop: isMeal,
        suggested: !likedSet.has(id),
      });
      t = depart;
      prev = id;
    }

    let returnLeg: RouteLeg | undefined;
    let end = t;
    if (s.deadline) {
      returnLeg = leg(prev, RETURN, t);
      if (returnLeg.blocked) hard += 1;
      travel += legCost(returnLeg);
      end = t + returnLeg.durationMinutes;
    }
    const over = Math.max(0, end - windowEnd);
    if (over > 0) hard += 1;
    const cost = travel + waiting * 0.5 + soft + hard * 1000 + over * 50;
    return { stops, returnLeg, end, hardViolations: hard, blocked, noSlot, cost };
  };

  /**
   * The cost (and hard-violation count) `simulate` would give for `order` with
   * the stretch order[i..j] reversed, without building any stops. Same
   * arithmetic in the same order as `simulate`, so the numbers are identical;
   * 2-opt only needs these, and builds the full result once at the end.
   */
  const simulateCost = (order: string[], mealId: string | undefined, i = 0, j = -1): number => {
    let t = windowStart;
    let prev = START;
    let hard = 0;
    let travel = 0;
    let waiting = 0;
    let soft = 0;
    for (let k = 0; k < order.length; k++) {
      const id = order[k >= i && k <= j ? i + j - k : k];
      const a = byId.get(id)!;
      const l = leg(prev, id, t);
      if (l.blocked) hard += 1;
      travel += legCost(l);
      const arrive = t + l.durationMinutes;
      const isMeal = id === mealId;
      const visit = isMeal ? Math.min(a.visitMinutes.typical, SCHEDULER.mealMaxMin) : a.visitMinutes.typical;
      let start = arrive;
      const iv = intervalsOf(a).find((x) => Math.max(arrive, x.start) + visit <= x.end);
      if (iv) start = Math.max(arrive, iv.start);
      else hard += 1;
      waiting += start - arrive;
      if (isMeal) soft += Math.max(0, Math.abs(start - mid) - SCHEDULER.mealToleranceMin) * 3;
      t = start + visit;
      prev = id;
    }
    let end = t;
    if (s.deadline) {
      const returnLeg = leg(prev, RETURN, t);
      if (returnLeg.blocked) hard += 1;
      travel += legCost(returnLeg);
      end = t + returnLeg.durationMinutes;
    }
    const over = Math.max(0, end - windowEnd);
    if (over > 0) hard += 1;
    return travel + waiting * 0.5 + soft + hard * 1000 + over * 50;
  };

  // --- Ordering: nearest neighbor + 2-opt ----------------------------------
  const orderUncached = (ids: string[], mealId?: string): SimResult => {
    if (!ids.length) return simulate([], mealId);
    // Nearest neighbor by travel minutes from the start point.
    const remaining = [...ids];
    const nn: string[] = [];
    let cur = START;
    while (remaining.length) {
      let bi = 0;
      let bd = Infinity;
      remaining.forEach((id, i) => {
        const d = leg(cur, id, windowStart).durationMinutes;
        if (d < bd || (d === bd && id < remaining[bi])) {
          bd = d;
          bi = i;
        }
      });
      cur = remaining.splice(bi, 1)[0];
      nn.push(cur);
    }
    // 2-opt: reverse segments while it lowers the cost.
    let best = nn;
    let bestCost = simulateCost(best, mealId);
    for (let pass = 0; pass < SCHEDULER.maxTwoOptPasses; pass++) {
      let improved = false;
      for (let i = 0; i < best.length - 1; i++) {
        for (let j = i + 1; j < best.length; j++) {
          const cost = simulateCost(best, mealId, i, j);
          if (cost < bestCost - 1e-9) {
            best = [...best.slice(0, i), ...best.slice(i, j + 1).reverse(), ...best.slice(j + 1)];
            bestCost = cost;
            improved = true;
          }
        }
      }
      if (!improved) break;
    }
    return simulate(best, mealId);
  };
  // The same set of stops always orders the same way, so remember the answers
  // (adding a place that doesn't fit asks twice: once to try, once for the reason).
  const orderCache = new Map<string, SimResult>();
  const order = (ids: string[], mealId?: string): SimResult => {
    const key = `${mealId ?? ''}|${ids.join('|')}`;
    let r = orderCache.get(key);
    if (!r) orderCache.set(key, (r = orderUncached(ids, mealId)));
    return r;
  };

  // --- Candidates ------------------------------------------------------------
  const removed = new Set(input.removedIds ?? []);
  const seen = new Set<string>();
  const liked = profile.swipes
    .filter((sw) => sw.decision !== 'dislike' && byId.has(sw.attractionId))
    .filter((sw) => (seen.has(sw.attractionId) ? false : (seen.add(sw.attractionId), true)));
  const likedSet = new Set(liked.map((l) => l.attractionId));
  const mustIds = liked.filter((l) => l.decision === 'superlike').map((l) => l.attractionId);
  // Places the user added by swapping count as their own picks from now on.
  for (const id of input.pinnedIds ?? []) if (byId.has(id)) likedSet.add(id);
  const pinned = (input.pinnedIds ?? []).filter((id) => byId.has(id) && !mustIds.includes(id));
  const others = liked
    .map((l) => l.attractionId)
    .filter((id) => !mustIds.includes(id) && !pinned.includes(id))
    .sort((x, y) => score(byId.get(y)!) - score(byId.get(x)!) || x.localeCompare(y));
  const mustSorted = [...mustIds].sort((x, y) => score(byId.get(y)!) - score(byId.get(x)!) || x.localeCompare(y));

  const didNotFit: DidNotFit[] = [];
  let selected: string[] = [];
  let mealId: string | undefined;
  const warnings: ItineraryWarning[] = [];
  // Use the attraction's neighborhood id, or find the polygon it sits in (live sources won't set the id).
  const statusOf = (a: Attraction) =>
    a.neighborhoodId
      ? statusById.get(a.neighborhoodId)?.visitorStatus
      : neighborhoods.find((f) => pointInArea(a.location, f.geometry))?.properties.visitorStatus;

  const rejected = new Set<string>();
  const reject = (id: string, reason: DidNotFit['reason']) => {
    if (rejected.has(id)) return;
    rejected.add(id);
    didNotFit.push({ attractionId: id, reason, mustDo: mustIds.includes(id) });
  };

  // Up-front reasons that no ordering can fix.
  const usable = (id: string): boolean => {
    if (rejected.has(id) || selected.includes(id)) return false;
    if (removed.has(id)) {
      reject(id, 'removed-by-user');
      return false;
    }
    const a = byId.get(id)!;
    if (!eligibleForTrip(a, { ...s, transport: 'walk+transit' }, (x) => (avoidOn ? statusOf(x) : undefined), sunset)) {
      const inAvoid = avoidOn && (statusOf(a) === 'avoid' || statusOf(a) === 'avoid-after-dark');
      reject(id, inAvoid ? 'no-safe-route' : 'closed-during-window');
      return false;
    }
    return true;
  };

  let current = order([]);

  const tryAdd = (id: string, asMeal = false): boolean => {
    const trial = order([...selected, id], asMeal ? id : mealId);
    if (trial.hardViolations === 0) {
      selected = trial.stops.map((st) => st.attractionId);
      if (asMeal) mealId = id;
      current = trial;
      return true;
    }
    return false;
  };
  const addOrReject = (id: string) => {
    if (!tryAdd(id)) {
      const probe = order([...selected, id], mealId);
      reject(id, probe.blocked.has(id) ? 'no-safe-route' : 'not-enough-time');
    }
  };

  if (current.hardViolations > 0 && s.deadline) {
    warnings.push({
      code: 'deadline-unreachable',
      message: `Even going straight back, you can't reach ${s.deadline.returnPointName} with your ${s.deadline.bufferMinutes}-minute buffer. Leave now.`,
    });
  }

  const needMeal = windowLen > SCHEDULER.mealIfWindowOverMin;

  if (input.manualOrder) {
    // ---- The user's own order ------------------------------------------------
    let seq = input.manualOrder.filter((id) => byId.has(id) && usable(id));
    seq = seq.filter((id, i) => seq.indexOf(id) === i);
    // A planner-suggested meal the user kept still counts as a pick.
    for (const id of seq) likedSet.add(id);
    if (needMeal) mealId = seq.find((id) => byId.get(id)!.mealStop);

    // Swapped-in places go where they cost least.
    for (const id of pinned) {
      if (seq.includes(id) || !usable(id)) continue;
      let best: string[] | undefined;
      let bestCost = Infinity;
      for (let i = 0; i <= seq.length; i++) {
        const cand = [...seq.slice(0, i), id, ...seq.slice(i)];
        const sim = simulate(cand, mealId);
        const c = sim.cost;
        if (c < bestCost) {
          bestCost = c;
          best = cand;
        }
      }
      if (best) seq = best;
    }

    // If the order no longer works, drop what breaks it, newest problems first.
    for (let guard = 0; guard < 100; guard++) {
      const sim = simulate(seq, mealId);
      if (sim.hardViolations === 0 || !seq.length) break;
      const blockedId = seq.find((id) => sim.blocked.has(id));
      const closedId = seq.find((id) => sim.noSlot.has(id));
      let drop: string;
      let reason: DidNotFit['reason'];
      if (blockedId) [drop, reason] = [blockedId, 'no-safe-route'];
      else if (closedId) [drop, reason] = [closedId, 'closed-at-that-time'];
      else {
        const lastOptional = [...seq].reverse().find((id) => !mustIds.includes(id) && !pinned.includes(id));
        drop = lastOptional ?? seq[seq.length - 1];
        reason = 'not-enough-time';
      }
      seq = seq.filter((id) => id !== drop);
      if (drop === mealId) mealId = undefined;
      reject(drop, reason);
    }
    current = simulate(seq, mealId);
    selected = seq;
    for (const id of [...mustSorted, ...pinned, ...others]) {
      if (!selected.includes(id) && usable(id)) reject(id, 'not-enough-time');
    }
    if (needMeal && !mealId) {
      warnings.push({ code: 'no-meal-stop', message: 'No meal stop in your plan. Consider a snack along the way.' });
    }
  } else {
    // 1. Must-dos.
    for (const id of mustSorted) if (usable(id)) addOrReject(id);

    // 2. Meal stop for long windows: a liked meal place if possible, else a suggestion.
    if (needMeal) {
      const inPlan = selected.filter((id) => byId.get(id)!.mealStop);
      // Re-label an existing must-do as the meal if it is a meal place.
      if (inPlan.length) {
        const trial = order(selected, inPlan[0]);
        if (trial.hardViolations === 0) {
          mealId = inPlan[0];
          current = trial;
          selected = trial.stops.map((st) => st.attractionId);
        }
      }
      if (!mealId) {
        const likedMeals = others.filter((id) => byId.get(id)!.mealStop);
        for (const id of likedMeals) {
          if (usable(id) && tryAdd(id, true)) {
            others.splice(others.indexOf(id), 1);
            break;
          }
        }
      }
      if (!mealId) {
        const centroid = routeCentroid(selected.map((id) => byId.get(id)!.location), s.startPoint);
        const suggestions = attractions
          .filter((a) => a.mealStop && !likedSet.has(a.id) && !removed.has(a.id))
          .filter((a) => eligibleForTrip(a, s, (x) => (avoidOn ? statusOf(x) : undefined), sunset))
          .sort((a, b) => walkingKm(centroid, a.location) - walkingKm(centroid, b.location) || a.id.localeCompare(b.id))
          .slice(0, SCHEDULER.mealCandidatesToTry);
        for (const a of suggestions) if (tryAdd(a.id, true)) break;
      }
      if (!mealId) {
        warnings.push({ code: 'no-meal-stop', message: 'No meal stop fits your plan. Consider a snack along the way.' });
      }
    }

    // 3. Swapped-in places, then 4. other likes by score.
    for (const id of pinned) if (usable(id)) addOrReject(id);
    for (const id of others) if (usable(id)) addOrReject(id);
  }

  // --- Warnings ----------------------------------------------------------------
  for (const d of didNotFit) {
    if (d.mustDo && d.reason !== 'removed-by-user') {
      warnings.push({
        code: 'dropped-must-do',
        attractionId: d.attractionId,
        message: `Your must-do ${byId.get(d.attractionId)!.name} couldn't fit.`,
      });
    }
  }
  if (didNotFit.some((d) => d.reason === 'no-safe-route')) {
    warnings.push({
      code: 'no-safe-route',
      message: avoidOn
        ? 'Some places can only be reached through flagged areas, so they are left out. Turn off "Avoid flagged areas" in setup to include them.'
        : 'Some places have no route.',
    });
  }
  const slack = windowEnd - current.end;
  if (s.deadline && slack < SCHEDULER.tightSlackMin) {
    warnings.push({
      code: 'tight-deadline',
      message: `Only ${Math.max(0, Math.round(slack))} minutes to spare before your buffer starts.`,
    });
  }
  if (input.rainExpected) {
    warnings.push({ code: 'rain-forecast', message: 'Rain is forecast, so indoor places were favored.' });
  }
  const cautionIds = new Set<string>();
  for (const st of current.stops) {
    st.legIn.viaNeighborhoodIds?.forEach((id) => cautionIds.add(id));
    const nb = byId.get(st.attractionId)!.neighborhoodId;
    if (nb) cautionIds.add(nb);
  }
  current.returnLeg?.viaNeighborhoodIds?.forEach((id) => cautionIds.add(id));
  const elevated = [...cautionIds]
    .map((id) => statusById.get(id))
    .filter((p) => p && (p.cautionLevel === 'elevated' || p.cautionLevel === 'high'))
    .map((p) => p!.name);
  if (elevated.length) {
    warnings.push({
      code: 'elevated-caution-on-route',
      message: `Your route passes through areas with elevated caution: ${elevated.join(', ')}. Tap the badges for details.`,
    });
  }

  const now = input.now ?? new Date();
  return {
    id: `${s.destinationId}-${s.date}-${now.getTime()}`,
    createdAt: now.toISOString(),
    settings: s,
    stops: current.stops,
    returnLeg: current.returnLeg,
    endsAt: fromMinutes(current.end),
    slackMinutes: Math.max(0, Math.round(slack)),
    didNotFit,
    warnings,
    sunsetMinutes: sunset,
  };
}

function routeCentroid(points: LatLng[], fallback: LatLng): LatLng {
  if (!points.length) return fallback;
  const lat = points.reduce((s, p) => s + p.lat, 0) / points.length;
  const lng = points.reduce((s, p) => s + p.lng, 0) / points.length;
  return { lat, lng };
}

/**
 * "Swap for the next-best option": the best liked place that didn't fit for
 * lack of time, or else the best-scoring place the user hasn't swiped yet,
 * favoring ones near the stop being replaced.
 */
export function nextBestReplacement(
  plan: Itinerary,
  stopId: string,
  input: Pick<PlanInput, 'attractions' | 'profile' | 'rainExpected' | 'neighborhoods' | 'sunsetMinutes'>,
): string | undefined {
  const byId = new Map(input.attractions.map((a) => [a.id, a]));
  const removedStop = byId.get(stopId);
  const ctx = scoreContextFrom(plan.settings, !!input.rainExpected);
  const score = (a: Attraction) => scoreAttraction(input.profile, a, ctx).total;
  const inPlan = new Set(plan.stops.map((st) => st.attractionId));

  const liked = plan.didNotFit
    .filter((d) => d.reason === 'not-enough-time' && d.attractionId !== stopId)
    .map((d) => byId.get(d.attractionId))
    .filter((a): a is Attraction => !!a)
    .sort((a, b) => score(b) - score(a) || a.id.localeCompare(b.id));
  if (liked.length) return liked[0].id;

  const swiped = new Set(input.profile.swipes.map((sw) => sw.attractionId));
  const statusById = new Map(input.neighborhoods.map((f) => [f.properties.id, f.properties.visitorStatus]));
  const statusOf = (a: Attraction) => (a.neighborhoodId ? statusById.get(a.neighborhoodId) : undefined);
  const near = (a: Attraction) => (removedStop ? walkingKm(removedStop.location, a.location) * 0.5 : 0);
  const fresh = input.attractions
    .filter((a) => a.id !== stopId && !inPlan.has(a.id) && !swiped.has(a.id))
    .filter((a) => eligibleForTrip(a, plan.settings, (x) => (plan.settings.avoidFlaggedAreas !== false ? statusOf(x) : undefined), input.sunsetMinutes))
    .sort((a, b) => score(b) - near(b) - (score(a) - near(a)) || a.id.localeCompare(b.id));
  return fresh[0]?.id;
}
