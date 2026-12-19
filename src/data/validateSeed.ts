/**
 * Structural and sanity checks for a destination's data. Pure function so the
 * same rules run in unit tests and could later run on live-source results.
 * Returns a list of human-readable problems; empty means valid.
 */
import { inBBox, pointInArea } from '../core/geo';
import {
  CATEGORIES,
  DAYS_OF_WEEK,
  VISITOR_STATUSES,
  CAUTION_LEVELS,
  type Attraction,
  type Destination,
  type NeighborhoodCollection,
  type OpeningHours,
} from '../core/types';

export const SAMPLE_DATA_MARKER = 'SAMPLE DATA TO VERIFY';

/**
 * Visitor status must never be derived from demographics. This is a coarse
 * tripwire on the status text, not a substitute for human review.
 */
const DEMOGRAPHIC_TERMS = [
  'race',
  'racial',
  'ethnic',
  'immigrant',
  'migrant',
  'minority',
  'religio',
  'income',
  'poverty',
  'poor ',
  'black',
  'white',
  'hispanic',
  'latino',
  'asian',
  'african',
];

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$|^24:00$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function checkHours(h: OpeningHours, where: string, errors: string[]) {
  if (h.alwaysOpen || h.unknown) return;
  if (!h.weekly || Object.keys(h.weekly).length === 0) {
    errors.push(`${where}: hours need alwaysOpen or at least one weekly day`);
    return;
  }
  for (const [day, ranges] of Object.entries(h.weekly)) {
    if (!(DAYS_OF_WEEK as readonly string[]).includes(day)) errors.push(`${where}: unknown day "${day}"`);
    for (const r of ranges ?? []) {
      if (!HHMM.test(r.open) || !HHMM.test(r.close)) {
        errors.push(`${where}: bad time range ${r.open}-${r.close} on ${day}`);
      }
      if (r.open === r.close) errors.push(`${where}: zero-length range on ${day}`);
    }
  }
}

export function validateAttractions(
  destination: Destination,
  attractions: Attraction[],
  neighborhoods: NeighborhoodCollection,
): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  const nbById = new Map(neighborhoods.features.map((f) => [f.properties.id, f]));

  for (const a of attractions) {
    const w = `attraction ${a.id}`;
    if (ids.has(a.id)) errors.push(`${w}: duplicate id`);
    ids.add(a.id);
    if (a.destinationId !== destination.id) errors.push(`${w}: destinationId mismatch`);
    if (!a.id.startsWith(`${destination.id}:`)) errors.push(`${w}: id must start with "${destination.id}:"`);
    if (!a.name?.trim()) errors.push(`${w}: missing name`);
    if (!a.categories?.length) errors.push(`${w}: needs at least one category`);
    for (const c of a.categories ?? []) {
      if (!(CATEGORIES as readonly string[]).includes(c)) errors.push(`${w}: unknown category "${c}"`);
    }
    if (new Set(a.categories).size !== a.categories.length) errors.push(`${w}: duplicate categories`);
    if (a.tags.some((t) => t !== t.toLowerCase())) errors.push(`${w}: tags must be lowercase`);
    const sentences = a.description.split(/[.!?](\s|$)/).filter((s) => s && s.trim()).length;
    if (!a.description || a.description.length > 260 || sentences > 3) {
      errors.push(`${w}: description should be 1-2 short sentences`);
    }
    if (!inBBox(a.location, destination.bbox)) errors.push(`${w}: location outside destination bbox`);
    const v = a.visitMinutes;
    if (!(v.min > 0 && v.min <= v.typical && v.typical <= v.max)) {
      errors.push(`${w}: visitMinutes must satisfy 0 < min <= typical <= max`);
    }
    if (![0, 1, 2, 3].includes(a.cost)) errors.push(`${w}: cost must be 0-3`);
    if (typeof a.indoor !== 'boolean') errors.push(`${w}: indoor must be boolean`);
    checkHours(a.hours, w, errors);
    if (a.source?.kind === 'seed' && a.source.verified !== false) {
      errors.push(`${w}: seed records must stay verified=false until checked by a person`);
    }
    if (a.neighborhoodId) {
      const nb = nbById.get(a.neighborhoodId);
      if (!nb) errors.push(`${w}: unknown neighborhoodId "${a.neighborhoodId}"`);
      else if (!pointInArea(a.location, nb.geometry)) {
        errors.push(`${w}: location is not inside its neighborhood polygon "${a.neighborhoodId}"`);
      }
    }
  }
  return errors;
}

export function validateNeighborhoods(destination: Destination, fc: NeighborhoodCollection): string[] {
  const errors: string[] = [];
  if (fc.type !== 'FeatureCollection') errors.push('neighborhoods: not a FeatureCollection');
  if (fc.metadata?.destinationId !== destination.id) errors.push('neighborhoods: metadata.destinationId mismatch');
  if (!fc.metadata?.disclaimer?.toLowerCase().includes('conditions change')) {
    errors.push('neighborhoods: metadata.disclaimer must say that conditions change');
  }
  const ids = new Set<string>();

  for (const f of fc.features) {
    const p = f.properties;
    const w = `neighborhood ${p.id}`;
    if (ids.has(p.id)) errors.push(`${w}: duplicate id`);
    ids.add(p.id);
    if (p.destinationId !== destination.id) errors.push(`${w}: destinationId mismatch`);
    if (!p.name?.trim() || !p.character?.trim()) errors.push(`${w}: needs name and character`);
    if (!p.description?.trim() || p.description.length > 500) errors.push(`${w}: description should be 1-3 sentences`);
    if (!(VISITOR_STATUSES as readonly string[]).includes(p.visitorStatus)) {
      errors.push(`${w}: invalid visitorStatus "${p.visitorStatus}"`);
    }
    if (!p.statusNote?.trim()) errors.push(`${w}: statusNote required`);
    if (!(CAUTION_LEVELS as readonly string[]).includes(p.cautionLevel)) {
      errors.push(`${w}: invalid cautionLevel "${p.cautionLevel}"`);
    }
    if (!p.cautionReason?.trim()) errors.push(`${w}: cautionReason required`);
    // Caution level and visitor status must tell the same story.
    if (p.visitorStatus === 'avoid' && p.cautionLevel !== 'high') {
      errors.push(`${w}: an "avoid" area must have cautionLevel "high"`);
    }
    if (p.visitorStatus === 'avoid-after-dark' && p.cautionLevel === 'low') {
      errors.push(`${w}: an "avoid-after-dark" area needs cautionLevel "elevated" or "high"`);
    }
    if (p.visitorStatus === 'recommended' && p.cautionLevel !== 'low') {
      errors.push(`${w}: a "recommended" area must have cautionLevel "low"`);
    }
    if ((p.visitorStatus === 'unknown') !== (p.cautionLevel === 'unknown')) {
      errors.push(`${w}: "unknown" status and "unknown" caution go together`);
    }
    if (!p.statusSources?.length && p.visitorStatus !== 'unknown') {
      errors.push(`${w}: at least one cited statusSource is required`);
    }
    for (const s of p.statusSources ?? []) {
      if (!/^https:\/\//.test(s.url)) errors.push(`${w}: source url must be https`);
      if (!ISO_DATE.test(s.accessed)) errors.push(`${w}: source accessed date must be YYYY-MM-DD`);
      if (!s.publisher?.trim() || !s.supports?.trim()) errors.push(`${w}: source needs publisher and supports`);
    }
    const statusText = [p.statusNote, p.cautionReason, ...(p.statusSources ?? []).map((s) => s.supports)]
      .join(' ')
      .toLowerCase();
    for (const term of DEMOGRAPHIC_TERMS) {
      if (statusText.includes(term)) {
        errors.push(`${w}: status text mentions "${term.trim()}"; status must not rest on demographics`);
      }
    }

    const polygons = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const poly of polygons) {
      for (const ring of poly) {
        if (ring.length < 4) errors.push(`${w}: ring needs at least 4 positions`);
        const [first, last] = [ring[0], ring[ring.length - 1]];
        if (first[0] !== last[0] || first[1] !== last[1]) errors.push(`${w}: ring is not closed`);
        for (const [lng, lat] of ring) {
          if (!inBBox({ lat, lng }, destination.bbox)) {
            errors.push(`${w}: vertex [${lng}, ${lat}] outside destination bbox`);
            break;
          }
        }
      }
    }
  }
  return errors;
}

export function validateDestination(d: Destination): string[] {
  const errors: string[] = [];
  const w = `destination ${d.id}`;
  if (!/^[a-z0-9-]+$/.test(d.id)) errors.push(`${w}: id must be a lowercase slug`);
  const [minLng, minLat, maxLng, maxLat] = d.bbox;
  if (!(minLng < maxLng && minLat < maxLat)) errors.push(`${w}: bbox is inverted`);
  if (!inBBox(d.center, d.bbox)) errors.push(`${w}: center outside bbox`);
  if (!d.timeZone.includes('/')) errors.push(`${w}: timeZone must be an IANA zone`);
  for (const p of d.presetPoints) {
    if (!inBBox(p.location, d.bbox)) errors.push(`${w}: preset point ${p.id} outside bbox`);
    if (!p.id.startsWith(`${d.id}:`)) errors.push(`${w}: preset point id ${p.id} must start with "${d.id}:"`);
  }
  return errors;
}
