/**
 * Opening-hours logic. Times are local minutes since midnight on the trip date;
 * values >= 1440 mean "after midnight" (the window can run past midnight).
 */
import { addDays, dayOfWeek, toMinutes } from './time';
import type { OpeningHours } from './types';

export interface Interval {
  start: number;
  end: number;
}

/**
 * Open intervals relevant to a trip date, in minutes relative to that date's
 * midnight. Includes the previous day's overnight spill (e.g. a bar open
 * 18:00-04:00 yesterday is open 0-240 today) and today's ranges that run into
 * tomorrow (end > 1440).
 */
export function openIntervals(hours: OpeningHours, date: string): Interval[] {
  // Hours with `unknown` but no weekly table: nothing is known, so don't rule the place out.
  // With a weekly table, `unknown` means "typical hours were assumed": those are used.
  if (hours.alwaysOpen || (hours.unknown && !hours.weekly)) return [{ start: 0, end: 2 * 1440 }];
  const out: Interval[] = [];
  const today = hours.weekly?.[dayOfWeek(date)] ?? [];
  const yesterday = hours.weekly?.[dayOfWeek(addDays(date, -1))] ?? [];

  for (const r of yesterday) {
    const o = toMinutes(r.open);
    const c = toMinutes(r.close);
    if (c <= o && c > 0) out.push({ start: 0, end: c });
  }
  for (const r of today) {
    const o = toMinutes(r.open);
    let c = toMinutes(r.close);
    if (c <= o) c += 1440;
    out.push({ start: o, end: c });
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Minutes of overlap between the attraction's opening hours and the window. */
export function openOverlapMinutes(hours: OpeningHours, date: string, window: Interval): number {
  return openIntervals(hours, date).reduce(
    (sum, iv) => sum + Math.max(0, Math.min(iv.end, window.end) - Math.max(iv.start, window.start)),
    0,
  );
}

/** True if a visit of `minVisit` minutes fits inside one open interval within the window. */
export function canVisitDuring(hours: OpeningHours, date: string, window: Interval, minVisit: number): boolean {
  return openIntervals(hours, date).some(
    (iv) => Math.min(iv.end, window.end) - Math.max(iv.start, window.start) >= minVisit,
  );
}

export function isOpenAt(hours: OpeningHours, date: string, minute: number): boolean {
  return openIntervals(hours, date).some((iv) => minute >= iv.start && minute < iv.end);
}
