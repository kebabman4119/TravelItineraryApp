/**
 * Itinerary generator. Pure and deterministic.
 *
 * Priority: must-dos (super likes) first, then a food stop for each meal
 * time the day covers (breakfast, lunch, dinner at the local times, see
 * meals.ts), then places the user swapped in, then the other likes
 * by score. Each candidate is added only if the whole plan still works
 * (opening hours, end time or deadline minus buffer, a safe route). Anything
 * liked that can't be added goes on the "didn't fit" list with a reason:
 * likes are never dropped silently.
 *
 * Ordering looks at all the stops at once, including the walk back at the
 * end (to the start point for a round trip, or the deadline's return point).
 * The cost is travel time + waiting + penalties (closed on arrival, running
 * late, a meal outside its usual hours). Small days (up to
 * SCHEDULER.exactOrderMaxStops stops, which is most days) are solved exactly
 * by branch and bound over every order. Bigger days start from nearest
 * neighbor and improve with 2-opt (reverse a stretch) and Or-opt (move a run
 * of 1-3 stops elsewhere) until neither helps. Walks through neighborhoods
 * tagged interesting count a little cheaper, so routes lean through them.
 */
import { isChainName } from './chains';
import { endPointOf } from './endPoint';
import { pointInArea } from './geo';
import { openIntervals, type Interval } from './hours';
import { MEAL_LABEL, mealTimesFor, mealsInWindow, mealWindowText, type MealWindow } from './meals';
import { estimateLeg, type RouteOptions } from './routing';
import { applyRoadRoute, applyStreetRoute, roadKey, streetKey, taxiIsMuchFaster, type StreetLeg } from './streetRoutes';
import { applyTransitRide, segmentHead, transitKey } from './transitRides';
import { DUSK_MINUTES, eligibleForTrip, scoreAttraction, scoreContextFrom, walkingKm } from './scoring';
import { effectiveEndMinutes, formatDuration, fromMinutes, toMinutes } from './time';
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
  TransitRide,
  TripSettings,
} from './types';

export const SCHEDULER = {
  /** Cost per minute a meal starts outside its usual window (e.g. lunch at 3:30 pm). */
  mealOffTimePenalty: 4,
  /** A meal starting more than this many minutes outside its window doesn't count as that meal. */
  mealOffTimeMaxMin: 30,
  /** Meal stops are capped at this length. */
  mealMaxMin: 60,
  /** Warn when the deadline leaves less slack than this. */
  tightSlackMin: 15,
  maxTwoOptPasses: 30,
  /** Days with at most this many stops get the best order of all (branch and bound); longer ones use local search. */
  exactOrderMaxStops: 8,
  /** Safety cap on orders tried by the exact search before it settles for the best found. */
  exactOrderMaxNodes: 60_000,
  /** Legs through neighborhoods tagged interesting count as this fraction of their minutes when ordering. */
  interestingLegDiscount: 0.85,
  /** How many meal options to try per meal before giving up. */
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
  /** Real transit rides by transitKey (null: looked, no direct line). They replace the estimate for that ride. */
  transitRides?: ReadonlyMap<string, TransitRide | null>;
  /** The destination's country, for local meal times (late dinners in Spain). */
  country?: string;
  now?: Date;
}

/** Meal stops in a plan: place id -> the meal it is. */
type MealMap = ReadonlyMap<string, MealWindow>;
const NO_MEALS: MealMap = new Map();
/** Minutes a meal starting at `start` is outside its usual window. */
const offTime = (m: MealWindow, start: number) => Math.max(0, m.start - start, start - m.end);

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
  const endPoint = endPointOf(s);
  const pointOf = (id: string): LatLng =>
    id === START ? s.startPoint : id === RETURN ? endPoint!.location : byId.get(id)!.location;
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
      const road = input.streetLegs?.size && l.mode !== 'walk' && l.points ? input.streetLegs.get(roadKey(l.points)) : undefined;
      const beforeRide = l;
      if (input.transitRides?.size && l.mode === 'transit' && l.points)
        l = applyTransitRide(l, input.transitRides.get(transitKey(l.points[0], l.points[l.points.length - 1])), opts.avoid, neighborhoods);
      if (road && !l.ride) l = applyRoadRoute(l, road, opts.avoid, neighborhoods);
      else if (road && l.ride) {
        // A slow line (long waits, a winding bus): suggest the taxi when it saves a lot of time.
        const taxi = applyRoadRoute({ ...beforeRide, note: undefined }, road, opts.avoid, neighborhoods);
        if (taxi.provider === 'osrm' && taxiIsMuchFaster(l.durationMinutes, taxi.durationMinutes))
          l = { ...taxi, note: `A taxi saves about ${formatDuration(l.durationMinutes - taxi.durationMinutes)} over the ${segmentHead(l.ride)} (${formatDuration(l.durationMinutes)} door to door).` };
      }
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
  const simulate = (order: string[], meals: MealMap = NO_MEALS): SimResult => {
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

    for (const [i, id] of order.entries()) {
      const a = byId.get(id)!;
      const l = leg(prev, id, t);
      if (l.blocked) {
        hard += 1;
        blocked.add(id);
      }
      travel += legCost(l);
      const arrive = t + l.durationMinutes;
      const meal = meals.get(id);
      const visit = meal ? Math.min(a.visitMinutes.typical, SCHEDULER.mealMaxMin) : a.visitMinutes.typical;

      // Early for a meal: free time until people eat here (lunch isn't at 11).
      const earliest = meal ? Math.max(arrive, meal.start) : arrive;
      let start = earliest;
      const iv = intervalsOf(a).find((i) => Math.max(earliest, i.start) + visit <= i.end);
      if (iv) start = Math.max(earliest, iv.start);
      else {
        hard += 1; // closed on arrival and no later slot today
        noSlot.add(id);
      }
      waiting += start - arrive;

      if (meal) soft += offTime(meal, start) * SCHEDULER.mealOffTimePenalty;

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
        isMealStop: !!meal,
        ...(meal ? { meal: meal.kind } : {}),
        suggested: !likedSet.has(id),
      });
      t = depart;
      prev = id;
    }

    let returnLeg: RouteLeg | undefined;
    let end = t;
    if (endPoint) {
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

  // --- Cost of an order, step by step -------------------------------------
  // Same arithmetic as `simulate`, without building stops. The state after a
  // prefix of the order is (time, place, cost so far); every step only adds
  // to the cost, so a prefix's cost is a lower bound for any order that
  // starts with it, which the exact search uses to prune.
  const breather = SCHEDULER.breatherMinutes[s.walking] ?? 0;
  /**
   * Go from `prev` (left at time t, before its spare minutes) to `id` and
   * visit it. Returns the cost added; the time the visit ends is left in stepT
   * (no tuple, to keep the hot loop allocation-free).
   */
  let stepT = 0;
  /** Hard problems (blocked walk, closed) the last `step` added. */
  let stepHard = 0;
  const step = (prev: string, t: number, id: string, meals: MealMap): number => {
    // Spare minutes are kept after every stop but the last, so add the
    // previous stop's spare only once we know another stop follows.
    if (prev !== START) t += breather;
    const a = byId.get(id)!;
    const l = leg(prev, id, t);
    let c = legCost(l);
    stepHard = 0;
    if (l.blocked) {
      c += 1000;
      stepHard += 1;
    }
    const arrive = t + l.durationMinutes;
    const meal = meals.get(id);
    const visit = meal ? Math.min(a.visitMinutes.typical, SCHEDULER.mealMaxMin) : a.visitMinutes.typical;
    const earliest = meal ? Math.max(arrive, meal.start) : arrive;
    let start = earliest;
    const ivs = intervalsOf(a);
    let found = false;
    for (let k = 0; k < ivs.length; k++) {
      if (Math.max(earliest, ivs[k].start) + visit <= ivs[k].end) {
        start = Math.max(earliest, ivs[k].start);
        found = true;
        break;
      }
    }
    if (!found) {
      c += 1000;
      stepHard += 1;
    }
    c += (start - arrive) * 0.5;
    if (meal) c += offTime(meal, start) * SCHEDULER.mealOffTimePenalty;
    stepT = start + visit;
    return c;
  };
  /** Cost of ending the day at time t at `prev`: the walk back (if any) and running late. Sets stepHard too. */
  const finishCost = (prev: string, t: number): number => {
    let c = 0;
    let end = t;
    stepHard = 0;
    if (endPoint) {
      const r = leg(prev, RETURN, t);
      if (r.blocked) {
        c += 1000;
        stepHard += 1;
      }
      c += legCost(r);
      end = t + r.durationMinutes;
    }
    const over = Math.max(0, end - windowEnd);
    if (over > 0) {
      c += 1000 + over * 50;
      stepHard += 1;
    }
    return c;
  };
  const costOf = (order: readonly string[], meals: MealMap): number => {
    let t = windowStart;
    let prev = START;
    let c = 0;
    for (let k = 0; k < order.length; k++) {
      c += step(prev, t, order[k], meals);
      t = stepT;
      prev = order[k];
    }
    return c + finishCost(prev, t);
  };

  // --- Ordering ---------------------------------------------------------------
  /** Nearest neighbor by travel minutes from the start point. */
  const nearestNeighbor = (ids: string[]): string[] => {
    const remaining = [...ids];
    const nn: string[] = [];
    let cur = START;
    while (remaining.length) {
      let bi = 0;
      let bd = Infinity;
      for (let i = 0; i < remaining.length; i++) {
        const d = leg(cur, remaining[i], windowStart).durationMinutes;
        if (d < bd || (d === bd && remaining[i] < remaining[bi])) {
          bd = d;
          bi = i;
        }
      }
      cur = remaining.splice(bi, 1)[0];
      nn.push(cur);
    }
    return nn;
  };

  /** 2-opt (reverse a stretch) and, with orOpt, Or-opt (move a run of 1-3 stops, either way round) until neither helps. */
  const localSearch = (start: string[], meals: MealMap, orOpt = true): { order: string[]; cost: number } => {
    let best = start;
    let bestCost = costOf(best, meals);
    const n = best.length;
    for (let pass = 0; pass < SCHEDULER.maxTwoOptPasses; pass++) {
      let improved = false;
      for (let i = 0; i < n - 1; i++) {
        for (let j = i + 1; j < n; j++) {
          const cand = [...best.slice(0, i), ...best.slice(i, j + 1).reverse(), ...best.slice(j + 1)];
          const c = costOf(cand, meals);
          if (c < bestCost - 1e-9) [best, bestCost, improved] = [cand, c, true];
        }
      }
      for (let len = 1; orOpt && len <= 3 && len < n; len++) {
        for (let i = 0; i + len <= n; i++) {
          const seg = best.slice(i, i + len);
          const rest = [...best.slice(0, i), ...best.slice(i + len)];
          for (let k = 0; k <= rest.length; k++) {
            if (k === i) continue;
            for (const piece of len > 1 ? [seg, [...seg].reverse()] : [seg]) {
              const cand = [...rest.slice(0, k), ...piece, ...rest.slice(k)];
              const c = costOf(cand, meals);
              if (c < bestCost - 1e-9) [best, bestCost, improved] = [cand, c, true];
            }
          }
        }
      }
      if (!improved) break;
    }
    return { order: best, cost: bestCost };
  };

  /**
   * The best order of all, by branch and bound: try orders depth first and
   * drop any prefix that already costs at least as much as the best full
   * order found. Starts from the local-search answer, so it only ever
   * improves on it. If that answer doesn't work (closed, blocked or too
   * late), the only question is whether any order works, so prefixes with a
   * problem are dropped straight away.
   */
  const exactOrder = (ids: string[], meals: MealMap, seed: { order: string[]; cost: number }) => {
    let best = seed.order;
    let bestCost = seed.cost;
    let feasibleOnly = seed.cost >= 1000 && simulate(seed.order, meals).hardViolations > 0;
    const n = ids.length;
    const sorted = [...ids].sort();
    const used = new Array<boolean>(n).fill(false);
    const path: string[] = [];
    let nodes = 0;
    // Lower bound on what is still to come: every stop not yet visited has to
    // be walked to from somewhere, and the day has to end with a walk back.
    // Day and night legs differ (night avoids more), so take the cheaper.
    const night = Math.max(sunset, windowStart);
    // The same goes for time: each stop left takes its visit, its spare
    // minutes and at least its quickest walk in, so a day that can't fit them
    // before the end is dropped early.
    const both = (from: string, to: string): [RouteLeg, RouteLeg] => [leg(from, to, windowStart), leg(from, to, night)];
    const minIn = sorted.map(() => Infinity);
    const minInTime = sorted.map(() => Infinity);
    for (let k = 0; k < n; k++) {
      const to = sorted[k];
      for (const from of [START, ...sorted]) {
        if (from === to) continue;
        for (const l of both(from, to)) {
          minIn[k] = Math.min(minIn[k], legCost(l));
          minInTime[k] = Math.min(minInTime[k], l.durationMinutes + (from === START ? 0 : breather));
        }
      }
      const a = byId.get(to)!;
      minInTime[k] += meals.has(to) ? Math.min(a.visitMinutes.typical, SCHEDULER.mealMaxMin) : a.visitMinutes.typical;
    }
    let minBack = 0;
    let minBackTime = 0;
    if (endPoint) {
      minBack = minBackTime = Infinity;
      for (const from of sorted) {
        for (const l of both(from, RETURN)) {
          minBack = Math.min(minBack, legCost(l));
          minBackTime = Math.min(minBackTime, l.durationMinutes);
        }
      }
    }
    let toCome = minIn.reduce((x, y) => x + y, 0) + minBack;
    let timeToCome = minInTime.reduce((x, y) => x + y, 0) + minBackTime;
    const dfs = (prev: string, t: number, c: number) => {
      if (++nodes > SCHEDULER.exactOrderMaxNodes) return;
      if (path.length === n) {
        const total = c + finishCost(prev, t);
        if (feasibleOnly && stepHard > 0) return;
        if (feasibleOnly || total < bestCost - 1e-9) {
          bestCost = total;
          best = [...path];
          feasibleOnly = false;
        }
        return;
      }
      for (let k = 0; k < n; k++) {
        if (used[k]) continue;
        const id = sorted[k];
        const c2 = c + step(prev, t, id, meals);
        const t2 = stepT;
        // The day can't end before t2 plus the least time the rest needs.
        const rest = toCome - minIn[k];
        const restTime = timeToCome - minInTime[k];
        const over = t2 + restTime - windowEnd;
        const late = over > 0;
        const bound = c2 + rest + (late ? 1000 + over * 50 : 0);
        if (feasibleOnly ? stepHard > 0 || late : bound >= bestCost - 1e-9) continue;
        used[k] = true;
        path.push(id);
        toCome = rest;
        timeToCome = restTime;
        dfs(id, t2, c2);
        toCome += minIn[k];
        timeToCome += minInTime[k];
        path.pop();
        used[k] = false;
      }
    };
    dfs(START, windowStart, 0);
    return best;
  };

  const orderUncached = (ids: string[], meals: MealMap): SimResult => {
    if (!ids.length) return simulate([], meals);
    const exact = ids.length <= SCHEDULER.exactOrderMaxStops;
    // The exact search only needs a decent first answer to prune with, so 2-opt is enough there.
    const local = localSearch(nearestNeighbor(ids), meals, !exact);
    const best = exact ? exactOrder(ids, meals, local) : local.order;
    return simulate(best, meals);
  };
  // The same set of stops always orders the same way, so remember the answers
  // (adding a place that doesn't fit asks twice: once to try, once for the reason).
  const orderCache = new Map<string, SimResult>();
  const order = (ids: string[], meals: MealMap = NO_MEALS): SimResult => {
    const key = `${[...meals].map(([id, m]) => `${m.kind}=${id}`).join(',')}|${ids.join('|')}`;
    let r = orderCache.get(key);
    if (!r) orderCache.set(key, (r = orderUncached(ids, meals)));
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
  let meals = new Map<string, MealWindow>();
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

  // --- Meals -----------------------------------------------------------------
  // Each meal time the day covers (local customs, see meals.ts) gets a food stop.
  const mealWindows = mealsInWindow(windowStart, windowEnd, mealTimesFor(input.country));
  const withMeal = (id: string, m: MealWindow) => new Map([...meals, [id, m]]);
  /** Every meal in the plan starts close enough to its usual hours. */
  const mealsOnTime = (r: SimResult, ms: MealMap) =>
    r.stops.every((st) => {
      const m = ms.get(st.attractionId);
      return !m || offTime(m, toMinutes(st.start)) <= SCHEDULER.mealOffTimeMaxMin;
    });
  /** Open for at least half an hour starting some time in the meal's window. */
  const servesMeal = (a: Attraction, m: MealWindow) =>
    intervalsOf(a).some((i) => i.start <= m.end && i.end - Math.max(i.start, m.start) >= 30);
  /** Cafés and bakeries for breakfast. */
  const breakfastish = (a: Attraction) => a.tags.some((t) => /^(cafe|coffee_shop|bakery|breakfast|brunch|pastry|pastelaria)$/.test(t));
  const mealWarning = (m: MealWindow, fits: boolean) =>
    warnings.push({
      code: 'no-meal-stop',
      message: `No ${MEAL_LABEL[m.kind].toLowerCase()} stop ${fits ? 'fits' : 'in'} your plan (usually ${mealWindowText(m)} here). Consider a snack along the way.`,
    });

  const tryAdd = (id: string, meal?: MealWindow): boolean => {
    const ms = meal ? withMeal(id, meal) : meals;
    const trial = order([...selected, id], ms);
    // A new stop may not push a meal out of its hours: food comes first at mealtimes.
    if (trial.hardViolations === 0 && (mealsOnTime(trial, ms) || !mealsOnTime(current, meals))) {
      selected = trial.stops.map((st) => st.attractionId);
      meals = ms;
      current = trial;
      return true;
    }
    return false;
  };
  const addOrReject = (id: string) => {
    if (!tryAdd(id)) {
      const probe = order([...selected, id], meals);
      reject(id, probe.blocked.has(id) ? 'no-safe-route' : 'not-enough-time');
    }
  };

  if (current.hardViolations > 0 && s.deadline) {
    warnings.push({
      code: 'deadline-unreachable',
      message: `Even going straight back, you can't reach ${s.deadline.returnPointName} with your ${s.deadline.bufferMinutes}-minute buffer. Leave now.`,
    });
  }

  if (input.manualOrder) {
    // ---- The user's own order ------------------------------------------------
    let seq = input.manualOrder.filter((id) => byId.has(id) && usable(id));
    seq = seq.filter((id, i) => seq.indexOf(id) === i);
    // A planner-suggested meal the user kept still counts as a pick.
    for (const id of seq) likedSet.add(id);
    // Food places in their order become the meals they fall closest to.
    if (mealWindows.length) {
      const plain = simulate(seq);
      for (const m of mealWindows) {
        let best: string | undefined;
        let bestOff = Infinity;
        for (const st of plain.stops) {
          if (!byId.get(st.attractionId)!.mealStop || meals.has(st.attractionId)) continue;
          const off = offTime(m, toMinutes(st.start));
          if (off < bestOff) [best, bestOff] = [st.attractionId, off];
        }
        if (best && bestOff <= 2 * SCHEDULER.mealOffTimeMaxMin) meals.set(best, m);
      }
    }

    // Swapped-in places go where they cost least.
    for (const id of pinned) {
      if (seq.includes(id) || !usable(id)) continue;
      let best: string[] | undefined;
      let bestCost = Infinity;
      for (let i = 0; i <= seq.length; i++) {
        const cand = [...seq.slice(0, i), id, ...seq.slice(i)];
        const sim = simulate(cand, meals);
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
      const sim = simulate(seq, meals);
      if (sim.hardViolations === 0 || !seq.length) break;
      const blockedId = seq.find((id) => sim.blocked.has(id));
      const closedId = seq.find((id) => sim.noSlot.has(id));
      let drop: string;
      let reason: DidNotFit['reason'];
      if (blockedId) [drop, reason] = [blockedId, 'no-safe-route'];
      else if (closedId) [drop, reason] = [closedId, 'closed-at-that-time'];
      else {
        const lastOptional = [...seq].reverse().find((id) => !mustIds.includes(id) && !pinned.includes(id) && !meals.has(id));
        drop = lastOptional ?? seq[seq.length - 1];
        reason = 'not-enough-time';
      }
      seq = seq.filter((id) => id !== drop);
      meals.delete(drop);
      reject(drop, reason);
    }
    current = simulate(seq, meals);
    selected = seq;
    for (const id of [...mustSorted, ...pinned, ...others]) {
      if (!selected.includes(id) && usable(id)) reject(id, 'not-enough-time');
    }
    const planned = new Set([...meals.values()].map((m) => m.kind));
    for (const m of mealWindows) if (!planned.has(m.kind)) mealWarning(m, false);
  } else {
    // 1. Must-dos.
    for (const id of mustSorted) if (usable(id)) addOrReject(id);

    // 2. A food stop at each mealtime: a must-do food place, else a liked one, else a suggestion.
    for (const m of mealWindows) {
      let done = false;
      for (const id of selected) {
        if (!byId.get(id)!.mealStop || meals.has(id) || !servesMeal(byId.get(id)!, m)) continue;
        const ms = withMeal(id, m);
        const trial = order(selected, ms);
        if (trial.hardViolations === 0 && mealsOnTime(trial, ms)) {
          [meals, current, done] = [ms, trial, true];
          selected = trial.stops.map((st) => st.attractionId);
          break;
        }
      }
      if (!done) {
        for (const id of others) {
          const a = byId.get(id)!;
          if (!a.mealStop || !servesMeal(a, m) || !usable(id)) continue;
          if (tryAdd(id, m)) {
            others.splice(others.indexOf(id), 1);
            done = true;
            break;
          }
        }
      }
      if (!done) {
        const centroid = routeCentroid(selected.map((id) => byId.get(id)!.location), s.startPoint);
        const suggestions = attractions
          .filter((a) => a.mealStop && !likedSet.has(a.id) && !removed.has(a.id) && !selected.includes(a.id) && !isChainName(a.name) && servesMeal(a, m))
          .filter((a) => eligibleForTrip(a, s, (x) => (avoidOn ? statusOf(x) : undefined), sunset))
          .sort(
            (a, b) =>
              (m.kind === 'breakfast' ? Number(breakfastish(b)) - Number(breakfastish(a)) : 0) ||
              walkingKm(centroid, a.location) - walkingKm(centroid, b.location) ||
              a.id.localeCompare(b.id),
          )
          .slice(0, SCHEDULER.mealCandidatesToTry);
        for (const a of suggestions) {
          if (tryAdd(a.id, m)) {
            done = true;
            break;
          }
        }
      }
      if (!done) mealWarning(m, true);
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

/** One place the user can swap a stop for. */
export interface SwapOption {
  attractionId: string;
  /** "liked": a place they liked that didn't fit. "new": one they haven't swiped yet. */
  source: 'liked' | 'new';
  /** Straight-line distance from the stop being replaced, in km. */
  km?: number;
}

/**
 * The places a stop can be swapped for, best first: liked places that didn't
 * fit for lack of time (by score), then the best-scoring places the user
 * hasn't swiped yet, favoring ones near the stop being replaced.
 */
export function swapOptions(
  plan: Itinerary,
  stopId: string,
  input: Pick<PlanInput, 'attractions' | 'profile' | 'rainExpected' | 'neighborhoods' | 'sunsetMinutes'>,
  maxNew = 5,
): SwapOption[] {
  const byId = new Map(input.attractions.map((a) => [a.id, a]));
  const removedStop = byId.get(stopId);
  const ctx = scoreContextFrom(plan.settings, !!input.rainExpected);
  const score = (a: Attraction) => scoreAttraction(input.profile, a, ctx).total;
  const inPlan = new Set(plan.stops.map((st) => st.attractionId));
  const km = (a: Attraction) => (removedStop ? walkingKm(removedStop.location, a.location) : undefined);

  const liked = plan.didNotFit
    .filter((d) => d.reason === 'not-enough-time' && d.attractionId !== stopId)
    .map((d) => byId.get(d.attractionId))
    .filter((a): a is Attraction => !!a)
    .sort((a, b) => score(b) - score(a) || a.id.localeCompare(b.id));

  const swiped = new Set(input.profile.swipes.map((sw) => sw.attractionId));
  const statusById = new Map(input.neighborhoods.map((f) => [f.properties.id, f.properties.visitorStatus]));
  const statusOf = (a: Attraction) => (a.neighborhoodId ? statusById.get(a.neighborhoodId) : undefined);
  const near = (a: Attraction) => (km(a) ?? 0) * 0.5;
  const fresh = input.attractions
    .filter((a) => a.id !== stopId && !inPlan.has(a.id) && !swiped.has(a.id))
    .filter((a) => eligibleForTrip(a, plan.settings, (x) => (plan.settings.avoidFlaggedAreas !== false ? statusOf(x) : undefined), input.sunsetMinutes))
    .sort((a, b) => score(b) - near(b) - (score(a) - near(a)) || a.id.localeCompare(b.id))
    .slice(0, maxNew);

  return [
    ...liked.map((a): SwapOption => ({ attractionId: a.id, source: 'liked', km: km(a) })),
    ...fresh.map((a): SwapOption => ({ attractionId: a.id, source: 'new', km: km(a) })),
  ];
}

/** "Swap for the next-best option": the first of `swapOptions`. */
export function nextBestReplacement(
  plan: Itinerary,
  stopId: string,
  input: Pick<PlanInput, 'attractions' | 'profile' | 'rainExpected' | 'neighborhoods' | 'sunsetMinutes'>,
): string | undefined {
  return swapOptions(plan, stopId, input, 1)[0]?.attractionId;
}
