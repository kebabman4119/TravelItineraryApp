/**
 * Live mode: compares the clock with the plan while the user is out.
 *
 * The user ticks stops off as they finish them. The first stop not ticked off
 * is the "current" one. If the clock is past its planned leave time, the user
 * is running late by that much. Waits built into the plan (for a place that
 * opens later) soak up some of the delay; the rest pushes the end of the day
 * back. When the pushed-back end eats into the deadline buffer (or past the
 * end time), the app warns and suggests later stops to skip. Pure.
 */
import { effectiveEndMinutes, fromMinutes, toMinutes } from './time';
import { endPointOf } from './endPoint';
import type { Itinerary, ItineraryStop } from './types';

export type LivePhase = 'not-trip-day' | 'before-start' | 'in-progress' | 'returning' | 'finished';
export type LiveSeverity = 'ok' | 'tight' | 'late';

export interface LiveStatus {
  phase: LivePhase;
  nowMinutes: number;
  /** Index of the first stop not ticked off, or -1 when all are done. */
  currentIndex: number;
  /** Minutes until the deadline itself (the departure), if one is set. */
  minutesToDeadline?: number;
  /** Minutes until the plan must be over: deadline minus buffer, or the end time. */
  minutesToEnd: number;
  /** How far behind the plan the user is now (0 when on time). */
  behindMinutes: number;
  /** When the day now looks set to end, local minutes since midnight. */
  projectedEnd: number;
  severity: LiveSeverity;
  message: string;
  /** Later stops to skip to get back on track, lowest priority first. */
  suggestSkip: string[];
}

/** Minutes a stop's removal is expected to save: its visit, any wait and breathing room, and roughly half its leg. */
export function minutesSavedBySkipping(st: ItineraryStop): number {
  return st.visitMinutes + st.waitMinutes + (st.spareMinutes ?? 0) + Math.round(st.legIn.durationMinutes / 2);
}

/**
 * @param doneIds stops the user has ticked off
 * @param now local date and time in the destination's zone (see nowInZone)
 */
export function liveStatus(plan: Itinerary, doneIds: readonly string[], now: { date: string; time: string }): LiveStatus {
  const s = plan.settings;
  const nowMin = toMinutes(now.time);
  const end = effectiveEndMinutes(s);
  const deadlineAt = s.deadline ? toMinutes(s.deadline.at) : undefined;
  const done = new Set(doneIds);
  const currentIndex = plan.stops.findIndex((st) => !done.has(st.attractionId));
  const planEnd = toMinutes(plan.endsAt);

  const base = {
    nowMinutes: nowMin,
    currentIndex,
    minutesToDeadline: deadlineAt !== undefined ? deadlineAt - nowMin : undefined,
    minutesToEnd: end - nowMin,
  };

  if (now.date !== s.date) {
    return {
      ...base,
      phase: 'not-trip-day',
      behindMinutes: 0,
      projectedEnd: planEnd,
      severity: 'ok',
      message: now.date < s.date ? `Live mode starts on ${s.date}.` : 'This trip date has passed.',
      suggestSkip: [],
    };
  }
  if (nowMin < toMinutes(s.startTime) && currentIndex === 0) {
    return {
      ...base,
      phase: 'before-start',
      behindMinutes: 0,
      projectedEnd: planEnd,
      severity: 'ok',
      message: `Your day starts at ${s.startTime}.`,
      suggestSkip: [],
    };
  }

  // How late are we? Past the current stop's leave time, or (all stops done)
  // past the time the plan has us heading back.
  const lastDepart = plan.stops.length ? toMinutes(plan.stops[plan.stops.length - 1].depart) : toMinutes(s.startTime);
  const expectedBy = currentIndex >= 0 ? toMinutes(plan.stops[currentIndex].depart) : lastDepart;
  const behind = Math.max(0, nowMin - expectedBy);
  const later = currentIndex >= 0 ? plan.stops.slice(currentIndex + 1) : [];
  // Waits for opening times and the breathing room the pace keeps both soak up lateness.
  const absorbed = later.reduce((sum, st) => sum + st.waitMinutes + (st.spareMinutes ?? 0), 0);
  const projectedEnd = planEnd + Math.max(0, behind - absorbed);

  const finished = currentIndex < 0 && (!plan.returnLeg || nowMin >= planEnd);
  const phase: LivePhase = finished ? 'finished' : currentIndex < 0 ? 'returning' : 'in-progress';

  let severity: LiveSeverity = 'ok';
  if (deadlineAt !== undefined && projectedEnd > deadlineAt) severity = 'late';
  else if (projectedEnd > end) severity = 'tight';
  if (finished) severity = 'ok';

  // Skip suggestions: later, non-must-do stops, latest first (the plan puts
  // higher-priority places earlier when it can), until the overrun is covered.
  const suggestSkip: string[] = [];
  if (severity !== 'ok') {
    let need = projectedEnd - end;
    const candidates = later.filter((st) => !st.mustDo).reverse();
    for (const st of candidates) {
      if (need <= 0) break;
      suggestSkip.push(st.attractionId);
      need -= minutesSavedBySkipping(st);
    }
  }

  let message: string;
  if (finished)
    message = s.deadline
      ? `You're at ${s.deadline.returnPointName}. Have a good ${s.deadline.kind}!`
      : plan.returnLeg
        ? `Back at ${s.startPointName}. Enjoy the rest of your day.`
        : 'All done. Enjoy the rest of your day.';
  else if (severity === 'late')
    message = `Running ${behind} min behind. At this pace you'd reach ${s.deadline!.returnPointName} at ${fromMinutes(projectedEnd)}, after your ${s.deadline!.kind} at ${s.deadline!.at}.`;
  else if (severity === 'tight')
    message = s.deadline
      ? `Running ${behind} min behind. You'd get back at ${fromMinutes(projectedEnd)}, eating into your ${s.deadline.bufferMinutes} min buffer.`
      : `Running ${behind} min behind. Your day would run until ${fromMinutes(projectedEnd)}, past ${s.endTime}.`;
  else if (phase === 'returning')
    message = `Head back to ${endPointOf(s)?.name ?? 'your end point'}${behind > 0 ? ' now' : ` by ${fromMinutes(lastDepart)}`}. You should get there about ${fromMinutes(projectedEnd)}.`;
  else if (behind > 0) message = `Running ${behind} min behind, but there's room in the plan to catch up.`;
  else message = 'On schedule.';

  return { ...base, phase, behindMinutes: behind, projectedEnd, severity, message, suggestSkip };
}

/** "2 h 05 min" style countdown text; negative means it has passed. */
export function countdownText(minutes: number): string {
  if (minutes < 0) return `${countdownText(-minutes)} ago`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h} h ${String(m).padStart(2, '0')} min` : `${m} min`;
}
