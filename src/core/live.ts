/**
 * Live mode: where the user should be right now, and how the rest of the day
 * shifts from here. Pure.
 *
 * The user ticks a stop off when they leave it ("Done"), and the time is kept.
 * The first stop not ticked off is the current one: the user is on the way
 * there until the walk or ride would have got them there, then they are at it.
 * From that moment the rest of the day is re-timed:
 *
 * - arriving early: the visit starts on arrival (unless the place opens later),
 *   so the whole day moves earlier;
 * - arriving late: the breathing room the pace keeps after each stop, and any
 *   wait for a place to open, soak up the delay first; the rest pushes the day back.
 *
 * When the pushed-back end eats into the end time or the deadline, the app
 * suggests later stops to skip (and always flags a stop that would be closed by
 * the time the user got there).
 */
import { effectiveEndMinutes, fromMinutes, toMinutes } from './time';
import { isOpenAt } from './hours';
import type { Attraction, Itinerary, ItineraryStop, RouteLeg } from './types';

/** Key in `doneAt` for "set off from the start point". */
export const LIVE_START_ID = '__start';

export type LivePhase = 'not-trip-day' | 'before-start' | 'heading' | 'here' | 'returning' | 'finished';
export type LiveSeverity = 'ok' | 'tight' | 'late';

export interface LiveStop {
  index: number;
  attractionId: string;
  /** Re-timed local minutes since midnight. */
  arrive: number;
  start: number;
  depart: number;
  /** Planned times, for "was 11:10". */
  plannedArrive: number;
  /** True if the place looks closed by the time the user would get there or before the visit ends. */
  closedThen: boolean;
  /** The leg into this stop. */
  legIn: RouteLeg;
}

export interface LiveDay {
  phase: LivePhase;
  nowMinutes: number;
  /** Index of the first stop not ticked off, or -1 when all are done. */
  currentIndex: number;
  /** When the user left (or is assumed to leave) for the current stop or the end point. */
  leftAt: number;
  /** The current stop and everything after it, re-timed from now. */
  rest: LiveStop[];
  /** When the day now looks set to end (back at the end point, or leaving the last stop). */
  projectedEnd: number;
  /** Minutes the day ends later than planned (0 when on time or early). */
  behindMinutes: number;
  /** Minutes the day now runs past the end time (or the deadline's leave-by), 0 when it fits. */
  overMinutes: number;
  /** Minutes until the plan must be over: deadline minus buffer, or the end time. */
  minutesToEnd: number;
  severity: LiveSeverity;
  /** Later stops to skip to get back on track: closed ones first, then lowest priority (latest) first. */
  suggestSkip: string[];
}

/** Minutes a stop's removal is expected to save: its visit, any wait and breathing room, and roughly half its leg. */
export function minutesSavedBySkipping(st: ItineraryStop): number {
  return st.visitMinutes + st.waitMinutes + (st.spareMinutes ?? 0) + Math.round(st.legIn.durationMinutes / 2);
}

/**
 * When a visit starts and ends if the user gets there at `arrive`.
 * A planned wait means the place opens later: the visit can't start before the planned start.
 * Otherwise it starts on arrival. Late arrivals give up breathing room first.
 */
function visitTimes(st: ItineraryStop, arrive: number): { start: number; depart: number } {
  const start = st.waitMinutes > 0 ? Math.max(arrive, toMinutes(st.start)) : arrive;
  const done = start + st.visitMinutes;
  const depart = Math.max(done, Math.min(toMinutes(st.depart), done + (st.spareMinutes ?? 0)));
  return { start, depart };
}

/**
 * @param doneAt  stop id (or LIVE_START_ID) -> local "HH:MM" when the user left it
 * @param now     local date and time in the destination's zone (see nowInZone)
 * @param byId    attractions, to check opening hours of re-timed stops
 */
export function liveDay(
  plan: Itinerary,
  doneAt: Readonly<Record<string, string>>,
  now: { date: string; time: string },
  byId?: ReadonlyMap<string, Attraction>,
): LiveDay {
  const s = plan.settings;
  const nowMin = toMinutes(now.time);
  const startMin = toMinutes(s.startTime);
  const end = effectiveEndMinutes(s);
  const deadlineAt = s.deadline ? toMinutes(s.deadline.at) : undefined;
  const planEnd = toMinutes(plan.endsAt);
  const currentIndex = plan.stops.findIndex((st) => doneAt[st.attractionId] === undefined);
  const prev = currentIndex > 0 ? plan.stops[currentIndex - 1] : currentIndex < 0 ? plan.stops[plan.stops.length - 1] : undefined;
  const leftAt = prev
    ? toMinutes(doneAt[prev.attractionId] ?? prev.depart)
    : doneAt[LIVE_START_ID] !== undefined
      ? toMinutes(doneAt[LIVE_START_ID])
      : startMin;

  const base = { nowMinutes: nowMin, currentIndex, leftAt, minutesToEnd: end - nowMin };
  const idle = (phase: LivePhase): LiveDay => ({
    ...base,
    phase,
    rest: retime(plan, Math.max(0, currentIndex), startMin, nowMin, s.date, byId, false),
    projectedEnd: planEnd,
    behindMinutes: 0,
    overMinutes: 0,
    severity: 'ok',
    suggestSkip: [],
  });
  if (now.date !== s.date) return idle('not-trip-day');
  if (currentIndex === 0 && doneAt[LIVE_START_ID] === undefined && nowMin < startMin) return idle('before-start');

  // Re-time from the current stop on.
  const rest = currentIndex >= 0 ? retime(plan, currentIndex, leftAt, nowMin, s.date, byId, true) : [];
  const cur = rest[0];
  const lastDepart = rest.length ? rest[rest.length - 1].depart : Math.max(leftAt, Math.min(nowMin, leftAt));
  const backLeg = plan.returnLeg?.durationMinutes ?? 0;
  const projectedEnd = rest.length ? lastDepart + backLeg : leftAt + backLeg;

  let phase: LivePhase;
  if (cur) phase = nowMin < cur.arrive ? 'heading' : 'here';
  else phase = plan.returnLeg && nowMin < projectedEnd ? 'returning' : 'finished';

  let severity: LiveSeverity = 'ok';
  if (phase !== 'finished') {
    if (deadlineAt !== undefined && projectedEnd > deadlineAt) severity = 'late';
    else if (projectedEnd > end) severity = 'tight';
  }

  // What to skip: places that will be closed by then always; then, while the day runs over,
  // later non-must-do stops, latest first (the planner puts higher-priority places earlier).
  const suggestSkip: string[] = rest.slice(1).filter((r) => r.closedThen).map((r) => r.attractionId);
  if (severity !== 'ok') {
    let need = projectedEnd - end - suggestSkip.reduce((n, id) => n + minutesSavedBySkipping(plan.stops.find((st) => st.attractionId === id)!), 0);
    const candidates = rest
      .slice(1)
      .map((r) => plan.stops[r.index])
      .filter((st) => !st.mustDo && !suggestSkip.includes(st.attractionId))
      .reverse();
    // One stop that frees enough time on its own beats several smaller ones.
    const single = need > 0 ? candidates.find((st) => minutesSavedBySkipping(st) >= need) : undefined;
    if (single) suggestSkip.push(single.attractionId);
    else
      for (const st of candidates) {
        if (need <= 0) break;
        suggestSkip.push(st.attractionId);
        need -= minutesSavedBySkipping(st);
      }
  }

  return {
    ...base,
    phase,
    rest,
    projectedEnd,
    behindMinutes: Math.max(0, projectedEnd - planEnd),
    overMinutes: phase === 'finished' ? 0 : Math.max(0, projectedEnd - end),
    severity,
    suggestSkip,
  };
}

function retime(
  plan: Itinerary,
  from: number,
  leftAt: number,
  nowMin: number,
  date: string,
  byId: ReadonlyMap<string, Attraction> | undefined,
  live: boolean,
): LiveStop[] {
  const out: LiveStop[] = [];
  let t = leftAt;
  plan.stops.slice(from).forEach((st, k) => {
    const index = from + k;
    if (!live) {
      out.push({ index, attractionId: st.attractionId, arrive: toMinutes(st.arrive), start: toMinutes(st.start), depart: toMinutes(st.depart), plannedArrive: toMinutes(st.arrive), closedThen: false, legIn: st.legIn });
      return;
    }
    const arrive = t + st.legIn.durationMinutes;
    let { start, depart } = visitTimes(st, arrive);
    // At the current stop: you can't leave before now.
    if (k === 0 && nowMin >= arrive) depart = Math.max(depart, nowMin);
    const a = byId?.get(st.attractionId);
    const closedThen = !!a && !(isOpenAt(a.hours, date, start) && isOpenAt(a.hours, date, Math.max(start, start + st.visitMinutes - 1)));
    out.push({ index, attractionId: st.attractionId, arrive, start, depart, plannedArrive: toMinutes(st.arrive), closedThen: k > 0 && closedThen, legIn: st.legIn });
    t = depart;
  });
  return out;
}

/** "2 h 05 min" style countdown text; negative means it has passed. */
export function countdownText(minutes: number): string {
  if (minutes < 0) return `${countdownText(-minutes)} ago`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h} h ${String(m).padStart(2, '0')} min` : `${m} min`;
}

/** "A", "A and B", "A, B and C". */
export function joinNames(names: readonly string[]): string {
  return names.length <= 2 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** "in 12 min", "now", "at 14:05" (beyond an hour). */
export function whenText(at: number, nowMin: number): string {
  const d = at - nowMin;
  if (d <= 0) return 'now';
  if (d < 60) return `in ${d} min`;
  return `at ${fromMinutes(at)}`;
}

/**
 * Live mode start: today in the destination, starting now (rounded up to the next
 * 5 minutes) and running 4 hours by default, never past 23:45.
 */
export function liveWindow(nowLocal: { date: string; time: string }, hours = 4): { date: string; startTime: string; endTime: string } {
  const start = Math.min(Math.ceil(toMinutes(nowLocal.time) / 5) * 5, 22 * 60 + 45);
  return { date: nowLocal.date, startTime: fromMinutes(start), endTime: fromMinutes(Math.min(start + hours * 60, 23 * 60 + 45)) };
}

/** The ready city the user is standing in: inside its box, else the nearest center within 30 km. */
export function cityAt<T extends { center: { lat: number; lng: number }; bbox: [number, number, number, number] }>(
  cities: readonly T[],
  here: { lat: number; lng: number },
): T | undefined {
  const inside = cities.filter((c) => here.lng >= c.bbox[0] && here.lng <= c.bbox[2] && here.lat >= c.bbox[1] && here.lat <= c.bbox[3]);
  const km = (c: T) => {
    const dLat = ((c.center.lat - here.lat) * Math.PI) / 180;
    const dLng = ((c.center.lng - here.lng) * Math.PI) / 180;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos((here.lat * Math.PI) / 180) * Math.cos((c.center.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
    return 6371 * 2 * Math.asin(Math.sqrt(a));
  };
  const pool = inside.length ? inside : cities.filter((c) => km(c) <= 30);
  return [...pool].sort((a, b) => km(a) - km(b))[0];
}
