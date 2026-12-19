/**
 * Relative street-crime caution for a city's neighborhoods, from official open
 * police data. Today that is data.police.uk (England, Wales and Northern Ireland;
 * free, no key). Other countries get nothing here and keep "Caution unknown":
 * a rating is only added where an official source can be cited, never guessed.
 */
import {
  CRIME_NOTE, monthBefore, policePoly, POLICE_UK_CATEGORIES, rateAreas, ringAreaKm2, type AreaCount,
} from '../../../core/crime';
import type { NeighborhoodFeature, Position } from '../../../core/types';
import { fetchJson } from '../../../services/http';

const BASE = 'https://data.police.uk/api';

/** Countries (as Nominatim names them) whose police publish street-level data on data.police.uk. */
export const hasPoliceData = (country: string) => /^united kingdom$/i.test(country.trim());

/** The area's biggest outer ring. */
function mainRing(f: NeighborhoodFeature): Position[] {
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  return polys.map((p) => p[0]).sort((a, b) => ringAreaKm2(b) - ringAreaKm2(a))[0] ?? [];
}

export const latestMonthUrl = () => `${BASE}/crime-last-updated`;
export const crimeUrl = (category: string, poly: string, month: string) => `${BASE}/crimes-street/${category}?poly=${poly}&date=${month}`;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** police.uk allows about 15 requests a second and answers 429 (with no CORS header, so browsers call it a CORS error) beyond that. */
export const CRIME_PACING = { retryWaitMs: 1500, gapMs: 300 };

export async function getWithRetry(url: string): Promise<unknown[]> {
  let wait = CRIME_PACING.retryWaitMs;
  for (let attempt = 0; ; attempt++) {
    try {
      const rows = await fetchJson<unknown[]>(url, {}, 20_000);
      await sleep(CRIME_PACING.gapMs); // stay well under the rate limit
      return rows;
    } catch (e) {
      if (attempt >= 3) throw e;
      await sleep(wait);
      wait *= 2;
    }
  }
}

export interface CrimeResult {
  /** The months counted, e.g. "2025-09 and 2025-10". */
  period: string;
  /** Incidents counted per area id; areas whose request failed are absent. */
  counts: Map<string, number>;
  ratings: Map<string, { level: 'low' | 'elevated'; perKm2: number }>;
}

export async function loadCrime(areas: NeighborhoodFeature[]): Promise<CrimeResult | undefined> {
  const last = await fetchJson<{ date?: string }>(latestMonthUrl(), {}, 15_000);
  const m1 = last.date?.slice(0, 7);
  if (!m1 || !/^\d{4}-\d{2}$/.test(m1)) throw new Error('data.police.uk did not say which month is the latest');
  const months = [monthBefore(m1), m1];
  const counts = new Map<string, number>();
  const areaKm = new Map<string, number>();
  const queue = [...areas];
  let failures = 0;
  const worker = async () => {
    for (let f = queue.shift(); f; f = queue.shift()) {
      const ring = mainRing(f);
      const km = ringAreaKm2(ring);
      if (km < 0.05) continue;
      const poly = policePoly(ring);
      try {
        let n = 0;
        for (const m of months)
          for (const c of POLICE_UK_CATEGORIES) {
            const rows = await getWithRetry(crimeUrl(c, poly, m));
            if (!Array.isArray(rows)) throw new Error('unexpected answer');
            n += rows.length;
          }
        counts.set(f.properties.id, n);
        areaKm.set(f.properties.id, km);
      } catch {
        // One area failing (too many results, a busy server) must not sink the rest, but a dead server should stop early.
        if (++failures > 8) queue.length = 0;
      }
    }
  };
  await Promise.all(Array.from({ length: 2 }, worker));
  const rows: AreaCount[] = [...counts].map(([id, count]) => ({ id, count, areaKm2: areaKm.get(id)! }));
  const rated = rateAreas(rows);
  if (!rated) return undefined;
  return {
    period: `${months[0]} and ${months[1]}`,
    counts,
    ratings: new Map(rated.map((r) => [r.id, { level: r.level as 'low' | 'elevated', perKm2: r.perKm2 }])),
  };
}

/** Writes the ratings and their citation onto the areas. Areas without a rating are left as they were. */
export function applyCrime(areas: NeighborhoodFeature[], result: CrimeResult, cityName: string, today = new Date().toISOString().slice(0, 10)): void {
  for (const f of areas) {
    const r = result.ratings.get(f.properties.id);
    if (!r) continue;
    const n = result.counts.get(f.properties.id) ?? 0;
    const per = Math.round(r.perKm2);
    f.properties.visitorStatus = 'fine';
    f.properties.cautionLevel = r.level;
    f.properties.cautionReason =
      r.level === 'elevated'
        ? `More reported street crime than most other areas of ${cityName}`
        : `Reported street crime is not unusually high for ${cityName}`;
    f.properties.statusNote = `${CRIME_NOTE} Reported here: ${n} incidents (about ${per} per km²) in ${result.period}.`;
    f.properties.statusSources = [
      {
        publisher: 'data.police.uk (UK police forces, Open Government Licence)',
        title: `Street-level crime, ${result.period}`,
        url: 'https://data.police.uk/',
        accessed: today,
        supports: `${n} reported incidents of violent crime, robbery and theft from the person inside this area in ${result.period} (about ${per} per km²).`,
      },
    ];
  }
}
