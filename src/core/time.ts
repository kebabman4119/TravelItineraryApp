/** Local wall-clock helpers. "HH:MM" <-> minutes since midnight. Pure. */
import { DAYS_OF_WEEK, type DayOfWeek, type HardDeadline, type TripSettings } from './types';

export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** Minutes since midnight -> "HH:MM", wrapping past 24h. */
export function fromMinutes(total: number): string {
  const t = ((Math.round(total) % 1440) + 1440) % 1440;
  const h = Math.floor(t / 60);
  const m = t % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function roundUpTo(minutes: number, step: number): number {
  return Math.ceil(minutes / step) * step;
}

/** Day of week for a "YYYY-MM-DD" date (calendar maths, no time zone involved). */
export function dayOfWeek(date: string): DayOfWeek {
  const [y, m, d] = date.split('-').map(Number);
  const js = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
  return DAYS_OF_WEEK[(js + 6) % 7];
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

/** Latest moment the plan may end: deadline minus buffer, else endTime. */
export function effectiveEndMinutes(s: Pick<TripSettings, 'endTime' | 'startTime'> & { deadline?: HardDeadline }): number {
  const start = toMinutes(s.startTime);
  let end = s.deadline ? toMinutes(s.deadline.at) - s.deadline.bufferMinutes : toMinutes(s.endTime);
  if (end <= start && !s.deadline) end += 1440; // window runs past midnight
  return end;
}

/** Usable minutes in the trip window (0 if the deadline leaves no time). */
export function windowMinutes(s: Pick<TripSettings, 'endTime' | 'startTime'> & { deadline?: HardDeadline }): number {
  return Math.max(0, effectiveEndMinutes(s) - toMinutes(s.startTime));
}

export function formatDuration(minutes: number): string {
  const m = Math.round(minutes);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}

/**
 * Current date and time in an IANA zone. Uses Intl (available in Hermes and
 * browsers); falls back to the device clock if the zone is unsupported.
 */
export function nowInZone(timeZone: string, now: Date = new Date()): { date: string; time: string } {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
    return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}` };
  } catch {
    const pad = (n: number) => String(n).padStart(2, '0');
    return {
      date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
      time: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
    };
  }
}
