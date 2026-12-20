/**
 * When people eat, by country. The planner puts a food stop in each meal
 * window the day covers (see scheduler.ts), using local customs: lunch at 2 pm
 * and dinner after 9 in Spain, dinner at 6 in the US or Japan.
 *
 * Times are local wall clock, in minutes after midnight. Each window is when
 * restaurants serve that meal and locals sit down for it, not the full opening
 * hours. Countries not listed use DEFAULT_MEALS. Sources: common travel
 * guidance (e.g. Remitly's "meal times in" series, idealista on Spain and
 * Portugal), checked Dec 2026.
 */
import { fromMinutes } from './time';

export type MealKind = 'breakfast' | 'lunch' | 'dinner';

export interface MealWindow {
  kind: MealKind;
  /** Earliest usual start, minutes after midnight. */
  start: number;
  /** Latest usual start, minutes after midnight. */
  end: number;
}

export const MEAL_LABEL: Record<MealKind, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner' };

const h = (hhmm: string) => {
  const [hh, mm] = hhmm.split(':').map(Number);
  return hh * 60 + mm;
};
const meals = (b: [string, string], l: [string, string], d: [string, string]): MealWindow[] => [
  { kind: 'breakfast', start: h(b[0]), end: h(b[1]) },
  { kind: 'lunch', start: h(l[0]), end: h(l[1]) },
  { kind: 'dinner', start: h(d[0]), end: h(d[1]) },
];

export const DEFAULT_MEALS = meals(['07:30', '09:30'], ['12:00', '14:00'], ['18:30', '20:30']);

/** Lowercase English country name (as Nominatim gives it with accept-language=en) -> meal windows. */
const BY_COUNTRY: Record<string, MealWindow[]> = {
  spain: meals(['08:30', '10:30'], ['14:00', '16:00'], ['21:00', '23:00']),
  greece: meals(['08:00', '10:00'], ['13:30', '15:30'], ['20:30', '22:30']),
  argentina: meals(['08:00', '10:00'], ['13:00', '15:00'], ['21:00', '23:00']),
  portugal: meals(['08:00', '10:00'], ['12:30', '14:30'], ['19:30', '21:30']),
  italy: meals(['07:30', '09:30'], ['12:30', '14:30'], ['19:30', '21:30']),
  france: meals(['07:30', '09:30'], ['12:00', '14:00'], ['19:30', '21:30']),
  mexico: meals(['08:00', '10:00'], ['14:00', '16:00'], ['20:00', '22:00']),
  'united states': meals(['07:00', '09:30'], ['11:30', '13:30'], ['17:30', '20:00']),
  canada: meals(['07:00', '09:30'], ['11:30', '13:30'], ['17:30', '20:00']),
  'united kingdom': meals(['07:30', '09:30'], ['12:00', '14:00'], ['18:30', '20:30']),
  germany: meals(['07:00', '09:30'], ['12:00', '14:00'], ['18:00', '20:00']),
  austria: meals(['07:00', '09:30'], ['12:00', '14:00'], ['18:00', '20:00']),
  czechia: meals(['07:00', '09:30'], ['11:30', '13:30'], ['18:00', '20:00']),
  japan: meals(['07:00', '09:00'], ['11:30', '13:30'], ['18:00', '20:00']),
};
const ALIASES: Record<string, string> = {
  'czech republic': 'czechia',
  usa: 'united states',
  'united states of america': 'united states',
  uk: 'united kingdom',
  'great britain': 'united kingdom',
  españa: 'spain',
  italia: 'italy',
  deutschland: 'germany',
  österreich: 'austria',
  'méxico': 'mexico',
  ελλάδα: 'greece',
  日本: 'japan',
};

/** Usual meal windows in a country (by its English name), or the default. */
export function mealTimesFor(country?: string): MealWindow[] {
  const k = (country ?? '').trim().toLowerCase();
  return BY_COUNTRY[ALIASES[k] ?? k] ?? DEFAULT_MEALS;
}

/** A meal must overlap the day by this much (or all of its window) to be planned. */
export const MEAL_MIN_OVERLAP = 60;

/**
 * The meals a day from `from` to `to` (minutes) covers: those whose window
 * overlaps the day by at least an hour (or entirely), so a day starting at
 * 9:30 doesn't get a breakfast stop and one ending at 18:45 doesn't get dinner.
 */
export function mealsInWindow(from: number, to: number, windows: MealWindow[]): MealWindow[] {
  return windows.filter((m) => {
    const overlap = Math.min(to, m.end) - Math.max(from, m.start);
    return overlap >= Math.min(MEAL_MIN_OVERLAP, m.end - m.start) && overlap > 0;
  });
}

/** "12:30-14:30" for a meal window. */
export const mealWindowText = (m: MealWindow) => `${fromMinutes(m.start)}-${fromMinutes(m.end)}`;
