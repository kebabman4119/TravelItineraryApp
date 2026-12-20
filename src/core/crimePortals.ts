/**
 * City open-data portals that publish police-reported incidents with map
 * coordinates. Pure config and logic; the requests are in
 * src/data/sources/live/crime.ts.
 *
 * Adding a city = adding one entry to CRIME_PORTALS. Each entry was checked
 * against the live portal (field names, date column, offense codes) before it
 * was added: never add one from documentation alone.
 *
 * All entries count the same kinds of incident, so the wording stays honest
 * across cities: violent crime against people (homicide, sexual assault,
 * assault), robbery, and theft from the person (pickpocketing, purse-snatching).
 * Property crime (shoplifting, car break-ins, burglary) is left out on purpose:
 * it says little about walking around as a visitor.
 *
 * Today every entry is a Socrata (SODA) portal, which most big US cities use.
 */
import { pointInArea } from './geo';
import type { AreaGeometry, LatLng } from './types';

export interface CrimePortal {
  /** Short stable id, e.g. "chicago". */
  id: string;
  /** City the portal covers, as shown to users. */
  city: string;
  /** Who publishes it, shown as the source. */
  publisher: string;
  /** Dataset name as the portal titles it. */
  title: string;
  /** Human page for the dataset (the citation link). */
  page: string;
  /** SODA host, e.g. "data.cityofchicago.org". */
  domain: string;
  /** SODA dataset id (4x4), e.g. "ijzp-q8t2". */
  dataset: string;
  /** [west, south, east, north] of the city's limits; a city is matched when its center is inside. */
  bbox: [number, number, number, number];
  /** Columns holding the incident's latitude and longitude. */
  lat: string;
  lon: string;
  /** Column holding when the incident happened. */
  date: string;
  /** SoQL condition picking violent crime, robbery and theft from the person. */
  kinds: string;
  /** SoQL condition that drops rows whose coordinates aren't numbers (some portals write "REDACTED"). */
  validCoords?: string;
}

/** NIBRS codes: 09A homicide, 11A rape, 13A/13B assault, 120 robbery, 23A pocket-picking, 23B purse-snatching. */
const NIBRS = (col: string) => `${col} in ('09A','11A','13A','13B','120','23A','23B')`;

export const CRIME_PORTALS: CrimePortal[] = [
  {
    // Checked 2026-12-20: latest row 2026-12-12; columns date, latitude, longitude, primary_type, description.
    id: 'chicago',
    city: 'Chicago',
    publisher: 'City of Chicago Data Portal (Chicago Police Department)',
    title: 'Crimes - 2001 to Present',
    page: 'https://data.cityofchicago.org/d/ijzp-q8t2',
    domain: 'data.cityofchicago.org',
    dataset: 'ijzp-q8t2',
    bbox: [-87.94, 41.64, -87.52, 42.03],
    lat: 'latitude',
    lon: 'longitude',
    date: 'date',
    kinds:
      "(primary_type in ('HOMICIDE','CRIMINAL SEXUAL ASSAULT','ASSAULT','BATTERY','ROBBERY') OR (primary_type='THEFT' AND description in ('POCKET-PICKING','PURSE-SNATCHING')))",
  },
  {
    // Checked 2026-12-20: "Current (Year To Date)" dataset, latest row 2026-09-30 (it lags a quarter); ofns_desc, pd_desc.
    id: 'new-york',
    city: 'New York City',
    publisher: 'NYC Open Data (New York Police Department)',
    title: 'NYPD Complaint Data Current (Year To Date)',
    page: 'https://data.cityofnewyork.us/d/5uac-w243',
    domain: 'data.cityofnewyork.us',
    dataset: '5uac-w243',
    bbox: [-74.26, 40.49, -73.7, 40.92],
    lat: 'latitude',
    lon: 'longitude',
    date: 'cmplnt_fr_dt',
    kinds:
      "(ofns_desc in ('MURDER & NON-NEGL. MANSLAUGHTER','RAPE','FELONY ASSAULT','ASSAULT 3 & RELATED OFFENSES','ROBBERY') OR pd_desc like 'LARCENY,GRAND FROM PERSON%' OR pd_desc like 'LARCENY,GRAND PERSON%')",
  },
  {
    // Checked 2026-12-20: moved from data.sfgov.org to data.sf.gov; latest row 2026-12-18; incident_category/subcategory.
    id: 'san-francisco',
    city: 'San Francisco',
    publisher: 'DataSF (San Francisco Police Department)',
    title: 'Police Department Incident Reports: 2018 to Present',
    page: 'https://data.sf.gov/d/wg3w-h783',
    domain: 'data.sf.gov',
    dataset: 'wg3w-h783',
    bbox: [-122.52, 37.7, -122.35, 37.84],
    lat: 'latitude',
    lon: 'longitude',
    date: 'incident_datetime',
    kinds:
      "(incident_category in ('Homicide','Rape','Assault','Robbery') OR incident_subcategory in ('Larceny Theft - Pickpocket','Larceny Theft - Purse Snatch'))",
  },
  {
    // Checked 2026-12-20: LAPD's NIBRS dataset (the older 2020-2024 one stopped); latest row 2026-11-28; hundred-block coordinates.
    id: 'los-angeles',
    city: 'Los Angeles',
    publisher: 'Los Angeles Open Data (Los Angeles Police Department)',
    title: 'LAPD NIBRS Offenses Dataset',
    page: 'https://data.lacity.org/d/k7nn-b2ep',
    domain: 'data.lacity.org',
    dataset: 'k7nn-b2ep',
    bbox: [-118.67, 33.7, -118.15, 34.34],
    lat: 'hndrdth_lat',
    lon: 'hndrdth_lon',
    date: 'date_occ',
    kinds: NIBRS('nibr_code'),
  },
  {
    // Checked 2026-12-20: latest row 2026-12-18; nibrs_offense_code; coordinates are text, some "REDACTED".
    id: 'seattle',
    city: 'Seattle',
    publisher: 'Seattle Open Data (Seattle Police Department)',
    title: 'SPD Crime Data: 2008-Present',
    page: 'https://data.seattle.gov/d/tazs-3rd5',
    domain: 'data.seattle.gov',
    dataset: 'tazs-3rd5',
    bbox: [-122.44, 47.49, -122.23, 47.74],
    lat: 'latitude',
    lon: 'longitude',
    date: 'offense_date',
    kinds: NIBRS('nibrs_offense_code'),
    validCoords: "latitude != 'REDACTED' AND longitude != 'REDACTED'",
  },
];

export const PORTAL_KINDS_TEXT = 'violent crime, robbery and theft from the person';

/** Days of incidents counted, ending at the dataset's latest incident (portals lag by days to months). */
export const PORTAL_WINDOW_DAYS = 90;
/** More rows than this means the answer was cut off: better no rating than an undercount. */
export const PORTAL_ROW_LIMIT = 50_000;

/** Pure: the portal covering a city whose center is here, if any. */
export function portalFor(center: LatLng): CrimePortal | undefined {
  return CRIME_PORTALS.find((p) => center.lng >= p.bbox[0] && center.lng <= p.bbox[2] && center.lat >= p.bbox[1] && center.lat <= p.bbox[3]);
}

const soda = (p: CrimePortal, params: Record<string, string>) =>
  `https://${p.domain}/resource/${p.dataset}.json?${new URLSearchParams(params).toString()}`;

/** URL for the dataset's latest incident time. */
export const latestUrl = (p: CrimePortal) => soda(p, { $select: `max(${p.date}) as latest` });

/** Pure: "YYYY-MM-DDT00:00:00", `days` before an ISO time. */
export function daysBefore(iso: string, days: number): string {
  const t = Date.parse(iso.endsWith('Z') || /[+-]\d\d:\d\d$/.test(iso) ? iso : `${iso}Z`);
  return new Date(t - days * 86_400_000).toISOString().slice(0, 10) + 'T00:00:00';
}

/**
 * URL for incident counts per coordinate inside a box, for the counted kinds,
 * from `since` to `until`. One request per city; the app sorts points into
 * areas itself, so any portal with plain lat/lon columns works.
 */
export function countsUrl(p: CrimePortal, box: [number, number, number, number], since: string, until: string): string {
  const [w, s, e, n] = box.map((v) => v.toFixed(5));
  const where = [
    p.kinds,
    ...(p.validCoords ? [p.validCoords] : []),
    `${p.date} >= '${since}'`,
    `${p.date} <= '${until}'`,
    `${p.lat}::number between ${s} and ${n}`,
    `${p.lon}::number between ${w} and ${e}`,
  ].join(' AND ');
  return soda(p, { $select: `${p.lat}, ${p.lon}, count(*) as n`, $where: where, $group: `${p.lat}, ${p.lon}`, $limit: String(PORTAL_ROW_LIMIT) });
}

export interface PointCount {
  lat: number;
  lng: number;
  n: number;
}

/** Pure: the portal's rows as points. Rows without usable coordinates are dropped. */
export function parseCounts(p: CrimePortal, rows: unknown): PointCount[] {
  if (!Array.isArray(rows)) throw new Error(`${p.domain} sent an unexpected answer`);
  return rows.flatMap((r: Record<string, unknown>) => {
    const lat = Number(r[p.lat]);
    const lng = Number(r[p.lon]);
    const n = Number(r.n);
    return Number.isFinite(lat) && Number.isFinite(lng) && lat !== 0 && n > 0 ? [{ lat, lng, n }] : [];
  });
}

/** Pure: incidents inside each area (by id). */
export function tally(points: PointCount[], areas: { id: string; geometry: AreaGeometry }[]): Map<string, number> {
  const out = new Map(areas.map((a) => [a.id, 0]));
  for (const pt of points) {
    const hit = areas.find((a) => pointInArea({ lat: pt.lat, lng: pt.lng }, a.geometry));
    if (hit) out.set(hit.id, (out.get(hit.id) ?? 0) + pt.n);
  }
  return out;
}
