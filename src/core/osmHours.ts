/**
 * Parses the common subset of OpenStreetMap `opening_hours` values into
 * OpeningHours. Supported:
 *   "24/7"
 *   "Mo-Fr 09:00-17:00; Sa 10:00-14:00"
 *   "Tu-Su 10:00-13:00,14:00-18:00"
 *   "Mo,We,Fr 08:00-12:00"   "Fr-Mo 18:00-02:00" (wraps the week and midnight)
 *   "Mo-Sa 09:00-19:00; Su off"   "09:00-17:00" (every day)
 *   public-holiday parts ("PH off", "Sa,PH 10:00-14:00") are ignored
 * Later rules replace earlier ones for the same day, as in the OSM spec.
 * Anything else (months, dates, "sunrise", "10:00+", comments, "||") returns
 * undefined so the caller can say "hours not listed" instead of guessing. Pure.
 * Spec: https://wiki.openstreetmap.org/wiki/Key:opening_hours/specification
 */
import { DAYS_OF_WEEK, type DayOfWeek, type OpeningHours, type TimeRange } from './types';

const OSM_DAYS: Record<string, DayOfWeek> = { Mo: 'mon', Tu: 'tue', We: 'wed', Th: 'thu', Fr: 'fri', Sa: 'sat', Su: 'sun' };
const TIME = /^([01]?\d|2[0-4]):([0-5]\d)$/;

function parseDays(sel: string): DayOfWeek[] | undefined {
  const out = new Set<DayOfWeek>();
  for (const part of sel.split(',')) {
    if (part === 'PH' || part === 'SH') continue;
    const m = part.match(/^(Mo|Tu|We|Th|Fr|Sa|Su)(?:-(Mo|Tu|We|Th|Fr|Sa|Su))?$/);
    if (!m) return undefined;
    const a = DAYS_OF_WEEK.indexOf(OSM_DAYS[m[1]]);
    const b = m[2] ? DAYS_OF_WEEK.indexOf(OSM_DAYS[m[2]]) : a;
    for (let i = a; ; i = (i + 1) % 7) {
      out.add(DAYS_OF_WEEK[i]);
      if (i === b) break;
    }
  }
  return [...out];
}

function pad(t: string): string {
  const [h, m] = t.split(':');
  return `${h.padStart(2, '0')}:${m}`;
}

function parseTimes(sel: string): TimeRange[] | undefined {
  const out: TimeRange[] = [];
  for (const part of sel.split(',')) {
    const [o, c, extra] = part.split('-');
    if (extra !== undefined || !o || !c || !TIME.test(o) || !TIME.test(c)) return undefined;
    let close = pad(c);
    // "26:00" style closes aren't valid here; 24:00 is.
    if (close > '24:00') return undefined;
    if (close === '00:00') close = '24:00';
    out.push({ open: pad(o), close });
  }
  return out;
}

export function parseOsmOpeningHours(value: string | undefined): OpeningHours | undefined {
  if (!value) return undefined;
  const v = value.trim();
  if (v === '24/7') return { alwaysOpen: true };
  if (v.includes('||') || v.includes('"')) return undefined;

  const weekly: Partial<Record<DayOfWeek, TimeRange[]>> = {};
  let any = false;
  for (const raw of v.split(';')) {
    const rule = raw.trim().replace(/\s+/g, ' ');
    if (!rule) continue;
    const tokens = rule.split(' ');
    let days: DayOfWeek[] = [...DAYS_OF_WEEK];
    let rest = tokens;
    if (/^[A-Z]/.test(tokens[0])) {
      // Rules only about holidays don't affect a normal week.
      if (/^(PH|SH)(,(PH|SH))*$/.test(tokens[0])) continue;
      const d = parseDays(tokens[0]);
      if (!d) return undefined;
      days = d;
      rest = tokens.slice(1);
    }
    if (rest.length !== 1) return undefined;
    const t = rest[0];
    if (t === 'off' || t === 'closed') {
      days.forEach((d) => (weekly[d] = []));
      any = true;
      continue;
    }
    if (t === '24/7' || t === '00:00-24:00') {
      days.forEach((d) => (weekly[d] = [{ open: '00:00', close: '24:00' }]));
      any = true;
      continue;
    }
    const times = parseTimes(t);
    if (!times) return undefined;
    days.forEach((d) => (weekly[d] = times));
    any = true;
  }
  if (!any) return undefined;
  // Days set to [] mean closed: drop them (missing days are closed).
  for (const d of DAYS_OF_WEEK) if (weekly[d] && weekly[d]!.length === 0) delete weekly[d];
  return { weekly, notes: `OpenStreetMap: ${v}` };
}
