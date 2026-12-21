/**
 * Sunset from the date and the city's position (NOAA's simplified solar
 * equations, good to a minute or two). Used when no weather forecast is
 * reachable, so "Sunset" on the plan is a real time rather than a guess.
 */
import { nowInZone, toMinutes } from './time';

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

/** Sunset as a UTC instant, or undefined during polar day or night. */
export function sunsetUtc(date: string, lat: number, lng: number): Date | undefined {
  return sunEventUtc(date, lat, lng, 'set');
}

/** Sunrise as a UTC instant, or undefined during polar day or night. */
export function sunriseUtc(date: string, lat: number, lng: number): Date | undefined {
  return sunEventUtc(date, lat, lng, 'rise');
}

function sunEventUtc(date: string, lat: number, lng: number, event: 'rise' | 'set'): Date | undefined {
  const [y, m, d] = date.split('-').map(Number);
  const start = Date.UTC(y, 0, 1);
  const doy = Math.floor((Date.UTC(y, m - 1, d) - start) / 86400000) + 1;
  const g = ((2 * Math.PI) / 365) * (doy - 1 + 0.5);
  const eqTime = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl =
    0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const cosHa = Math.cos(rad(90.833)) / (Math.cos(rad(lat)) * Math.cos(decl)) - Math.tan(rad(lat)) * Math.tan(decl);
  if (cosHa < -1 || cosHa > 1) return undefined;
  const ha = deg(Math.acos(cosHa));
  const minutesUtc = 720 - 4 * (event === 'set' ? lng - ha : lng + ha) - eqTime;
  return new Date(Date.UTC(y, m - 1, d) + Math.round(minutesUtc * 60000));
}

/** Local sunset in the city's time zone, minutes since midnight. */
export function sunsetMinutesAt(date: string, lat: number, lng: number, timeZone: string): number | undefined {
  const t = sunsetUtc(date, lat, lng);
  return t ? toMinutes(nowInZone(timeZone, t).time) : undefined;
}

/** Local sunrise in the city's time zone, minutes since midnight. */
export function sunriseMinutesAt(date: string, lat: number, lng: number, timeZone: string): number | undefined {
  const t = sunriseUtc(date, lat, lng);
  return t ? toMinutes(nowInZone(timeZone, t).time) : undefined;
}
