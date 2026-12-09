/**
 * Open-Meteo (keyless) hourly forecast -> "is rain expected during the trip?".
 * Fails soft: any network or parse error means "no rain info" (false).
 */
import type { Destination, TripSettings } from '../core/types';
import { effectiveEndMinutes, toMinutes } from '../core/time';
import { config } from './config';

/** Hourly precipitation probability (%) at or above this counts as rain. */
export const RAIN_PROBABILITY_THRESHOLD = 50;

export interface RainForecast {
  rainExpected: boolean;
  /** Max precipitation probability in the window, if known. */
  maxProbability?: number;
  /** Local sunset, minutes since midnight, if known. Used for "avoid after dark". */
  sunsetMinutes?: number;
}

export function buildForecastUrl(d: Destination, date: string): string {
  const q = new URLSearchParams({
    latitude: String(d.center.lat),
    longitude: String(d.center.lng),
    hourly: 'precipitation_probability',
    daily: 'sunset',
    timezone: d.timeZone,
    start_date: date,
    end_date: date,
  });
  return `${config.openMeteoBaseUrl}/forecast?${q.toString()}`;
}

/** Pure: pick the trip window's hours out of an Open-Meteo hourly response. */
export function rainFromHourly(
  hourly: { time: string[]; precipitation_probability: (number | null)[] },
  s: Pick<TripSettings, 'startTime' | 'endTime' | 'deadline'>,
): RainForecast {
  const start = toMinutes(s.startTime);
  const end = effectiveEndMinutes(s as TripSettings);
  let max: number | undefined;
  hourly.time.forEach((t, i) => {
    const minute = toMinutes(t.slice(11, 16));
    const p = hourly.precipitation_probability[i];
    if (p == null) return;
    if (minute + 60 > start && minute < end) max = Math.max(max ?? 0, p);
  });
  return { rainExpected: (max ?? 0) >= RAIN_PROBABILITY_THRESHOLD, maxProbability: max };
}

export async function fetchRainForecast(d: Destination, s: TripSettings): Promise<RainForecast> {
  try {
    const res = await fetch(buildForecastUrl(d, s.date));
    if (!res.ok) return { rainExpected: false };
    const json = await res.json();
    if (!json?.hourly?.time) return { rainExpected: false };
    return { ...rainFromHourly(json.hourly, s), sunsetMinutes: sunsetFromDaily(json.daily) };
  } catch {
    return { rainExpected: false };
  }
}

/** Pure: Open-Meteo daily.sunset ["2026-12-08T17:14"] -> 1034. */
export function sunsetFromDaily(daily?: { sunset?: string[] }): number | undefined {
  const t = daily?.sunset?.[0];
  if (!t || t.length < 16) return undefined;
  return toMinutes(t.slice(11, 16));
}
