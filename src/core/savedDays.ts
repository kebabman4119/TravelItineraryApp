/**
 * Saved days: every day you plan is kept on the device, so you can reopen it later
 * (Saved days tab). One entry per trip (city, date, start time); the newest edit wins.
 * Live days aren't kept here: they are about right now.
 */
import type { PreferenceProfile, TripSettings } from './types';

export interface SavedDay {
  /** tripKey(settings): city, date and start time. */
  key: string;
  settings: TripSettings;
  swipes: PreferenceProfile['swipes'];
  pinnedIds: string[];
  removedIds: string[];
  manualOrder?: string[];
  /** For the list, without loading the city. */
  cityName: string;
  stopCount: number;
  endsAt: string;
  photoUrl?: string;
  /** ISO time of the last change. */
  savedAt: string;
}

/** The most days kept; the oldest changes drop off first. */
export const MAX_SAVED_DAYS = 40;

/** Put `day` first, replacing an older copy of the same trip. */
export function upsertSavedDay(list: SavedDay[], day: SavedDay): SavedDay[] {
  return [day, ...list.filter((d) => d.key !== day.key)].slice(0, MAX_SAVED_DAYS);
}

/** True when nothing the list shows or reopens changed (so we don't rewrite storage for nothing). */
export function sameSavedDay(a: SavedDay | undefined, b: SavedDay): boolean {
  if (!a) return false;
  const strip = (d: SavedDay) => JSON.stringify({ ...d, savedAt: '' });
  return strip(a) === strip(b);
}

/** Coming up (today and later, soonest first) and past (most recent first). */
export function splitSavedDays(list: SavedDay[], today: string): { upcoming: SavedDay[]; past: SavedDay[] } {
  const byStart = (d: SavedDay) => `${d.settings.date} ${d.settings.startTime}`;
  const upcoming = list.filter((d) => d.settings.date >= today).sort((a, b) => byStart(a).localeCompare(byStart(b)));
  const past = list.filter((d) => d.settings.date < today).sort((a, b) => byStart(b).localeCompare(byStart(a)));
  return { upcoming, past };
}
