/**
 * Honest card text. A place's description comes from a real source (Wikipedia,
 * Wikivoyage, Wikidata, the mapper's own OSM description, or Google when the
 * user turned it on). When none exists, the card gets a plain line built only
 * from facts mappers recorded on OpenStreetMap (kind of place, cuisine, year,
 * artist, seating, diets, fees, access), never adjectives or claims nobody made.
 * Pure helpers, unit-tested.
 */
import type { Attraction, TextSource } from './types';

const clean = (s: string) => s.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
const list = (v: string | undefined, max = 3) =>
  (v ?? '')
    .split(';')
    .map(clean)
    .filter(Boolean)
    .slice(0, max);
const join = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
export const capitalize = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

const ARTWORK: Record<string, string> = { mural: 'Mural', graffiti: 'Graffiti artwork', sculpture: 'Sculpture', statue: 'Statue', installation: 'Art installation', relief: 'Relief', fountain: 'Fountain', mosaic: 'Mosaic' };
const MEMORIAL: Record<string, string> = { plaque: 'Memorial plaque', statue: 'Memorial statue', bust: 'Memorial bust', stele: 'Memorial stele', war_memorial: 'War memorial', obelisk: 'Obelisk' };

/** What a vague "Sight" or "Monument" actually is, from its other tags. */
const OTHER: [key: string, value: string, label: string][] = [
  ['amenity', 'theatre', 'Theatre'], ['amenity', 'arts_centre', 'Arts centre'], ['amenity', 'cinema', 'Cinema'], ['amenity', 'concert_hall', 'Concert hall'],
  ['amenity', 'fountain', 'Fountain'], ['amenity', 'library', 'Library'], ['amenity', 'planetarium', 'Planetarium'], ['amenity', 'casino', 'Casino'],
  ['man_made', 'lighthouse', 'Lighthouse'], ['man_made', 'tower', 'Tower'], ['man_made', 'bridge', 'Bridge'], ['man_made', 'pier', 'Pier'], ['man_made', 'windmill', 'Windmill'],
  ['railway', 'funicular', 'Funicular railway'], ['aerialway', 'cable_car', 'Cable car'], ['aerialway', 'gondola', 'Cable car'],
  ['leisure', 'stadium', 'Stadium'], ['leisure', 'marina', 'Marina'], ['leisure', 'water_park', 'Water park'],
  ['building', 'cathedral', 'Cathedral'], ['building', 'church', 'Church'], ['building', 'palace', 'Palace'], ['building', 'castle', 'Castle'], ['building', 'tower', 'Tower'],
  ['building', 'train_station', 'Railway station'], ['building', 'stadium', 'Stadium'], ['building', 'university', 'University building'],
  ['historic', 'bridge', 'Historic bridge'], ['historic', 'aqueduct', 'Aqueduct'], ['historic', 'building', 'Historic building'], ['historic', 'house', 'Historic house'],
  ['historic', 'memorial', 'Memorial'], ['historic', 'wayside_cross', 'Wayside cross'], ['historic', 'ship', 'Historic ship'], ['historic', 'wall', 'Historic wall'],
  ['natural', 'peak', 'Hilltop'], ['natural', 'cave_entrance', 'Cave'], ['waterway', 'waterfall', 'Waterfall'], ['place', 'square', 'Square'],
];
const VAGUE = /^(Sight|Monument)$/;

/** "Baroque", from building:architecture, for a style word to put in front. */
function style(tags: Record<string, string | undefined>): string {
  const s = tags['building:architecture'];
  return s && /^[a-z_]{4,24}$/.test(s) && !/^(modern|yes|no)$/.test(s) ? capitalize(clean(s)) + ' ' : '';
}

/** A more exact label than the place's kind, when the tags say so ("Mural", "Gothic church"). */
export function exactLabel(tags: Record<string, string | undefined>, kindLabel: string): string {
  const label = baseLabel(tags, kindLabel);
  const st = style(tags);
  return st && !label.toLowerCase().includes(st.trim().toLowerCase()) ? `${st}${label[0].toLowerCase()}${label.slice(1)}` : label;
}

function baseLabel(tags: Record<string, string | undefined>, kindLabel: string): string {
  if (tags.tourism === 'artwork' && tags.artwork_type && ARTWORK[tags.artwork_type]) return ARTWORK[tags.artwork_type];
  if (tags.historic === 'memorial' && tags.memorial && MEMORIAL[tags.memorial]) return MEMORIAL[tags.memorial];
  if (tags.amenity === 'place_of_worship' && tags.building === 'cathedral') return 'Cathedral';
  if (tags.amenity === 'place_of_worship' && tags.religion) {
    const what = tags.building === 'mosque' || tags.religion === 'muslim' ? 'Mosque' : tags.building === 'synagogue' || tags.religion === 'jewish' ? 'Synagogue' : tags.building === 'temple' || tags.religion === 'buddhist' || tags.religion === 'shinto' || tags.religion === 'hindu' ? 'Temple' : tags.building === 'chapel' ? 'Chapel' : tags.religion === 'christian' ? 'Church' : '';
    if (what) {
      const den = tags.denomination && tags.religion === 'christian' ? capitalize(clean(tags.denomination)) + ' ' : '';
      return `${den}${den ? what.toLowerCase() : what}`;
    }
  }
  if (VAGUE.test(kindLabel) || (kindLabel === 'Historic place of worship' && tags.building)) {
    const hit = OTHER.find(([k, v]) => tags[k] === v);
    if (hit) return hit[2];
    if (tags.bridge === 'yes' || tags.bridge === 'viaduct') return 'Bridge';
  }
  if (tags.tourism === 'museum' && tags.museum && tags.museum !== 'art' && /^[a-z_]{3,20}$/.test(tags.museum)) return `${capitalize(clean(tags.museum))} museum`;
  return kindLabel;
}

/** "Dedicated to Infante Dom Henrique" from memorial/artwork subject tags. */
function subject(tags: Record<string, string | undefined>): string | undefined {
  const s = tags['memorial:subject'] ?? tags.subject ?? tags['artwork_subject'];
  return s && s.length <= 60 && !/^[a-z_]+$/.test(s) ? clean(s) : undefined;
}

/**
 * Short, checkable facts from OSM tags, each a few words. Shown as chips on the
 * card and used to build the fallback line. Only what mappers recorded.
 */
export function osmFacts(tags: Record<string, string | undefined>): string[] {
  const facts: string[] = [];
  const subj = subject(tags);
  if (subj) facts.push(`Dedicated to ${subj}`);
  const year = (tags.start_date ?? '').match(/^(?:~|c\.?\s*)?(\d{3,4})/)?.[1];
  if (year && +year <= new Date().getFullYear()) facts.push(`From ${year}`);
  if (tags.architect && tags.architect.length <= 50) facts.push(`Architect: ${clean(tags.architect)}`);
  const artist = tags.artist_name ?? tags.artist;
  if (artist && artist.length <= 50) facts.push(`Artist: ${clean(artist)}`);
  if (tags.heritage) facts.push('Heritage-listed');
  if (tags.outdoor_seating === 'yes') facts.push('Outdoor seating');
  const veg = tags['diet:vegan'] === 'only' ? 'Vegan only' : tags['diet:vegetarian'] === 'only' ? 'Vegetarian only' : tags['diet:vegan'] === 'yes' ? 'Vegan options' : tags['diet:vegetarian'] === 'yes' ? 'Vegetarian options' : '';
  if (veg) facts.push(veg);
  if (tags['diet:gluten_free'] === 'yes') facts.push('Gluten-free options');
  if (tags.microbrewery === 'yes') facts.push('Brews its own beer');
  if (tags.live_music === 'yes') facts.push('Live music');
  if (tags.takeaway === 'yes' || tags.takeaway === 'only') facts.push(tags.takeaway === 'only' ? 'Takeaway only' : 'Takeaway');
  if (tags.fee === 'no') facts.push('Free to enter');
  else if (tags.fee === 'yes') facts.push('Admission charged');
  if (tags.wheelchair === 'yes') facts.push('Wheelchair accessible');
  return facts;
}

/** "Portuguese and seafood restaurant", or the label alone. */
function withCuisine(label: string, tags: Record<string, string | undefined>): string {
  const cuisines = list(tags.cuisine, 2).filter((c) => !/^(coffee shop|regional|international)$/i.test(c));
  return cuisines.length ? `${capitalize(join(cuisines))} ${label.toLowerCase()}` : label;
}

/**
 * The fallback card line, built only from tags: "Portuguese restaurant in
 * Cedofeita, Porto. Outdoor seating, vegetarian options." The area is added
 * later (see `withArea`) because neighborhoods load after the places.
 */
export function factsLine(tags: Record<string, string | undefined>, kindLabel: string, cityName: string, facts = osmFacts(tags)): string {
  const lead = `${withCuisine(exactLabel(tags, kindLabel), tags)} in ${cityName}.`;
  const street = tags['addr:street'] ? ` On ${clean(tags['addr:street'])}.` : '';
  const rest = facts.length ? ` ${capitalize(facts.map((f, i) => (i === 0 || /^[A-Z][a-z]+:/.test(f) ? f : f[0].toLowerCase() + f.slice(1))).join(', '))}.` : '';
  const inscription = tags.inscription && tags.inscription.length <= 140 ? ` Inscription: “${clean(tags.inscription)}”.` : '';
  return `${lead}${street}${rest}${inscription}`;
}

/** Put the neighborhood into a facts line: "… in Porto." -> "… in Cedofeita, Porto." Other text is left alone. */
export function withArea(a: Attraction, areaName: string | undefined, cityName: string): string {
  if (a.descriptionSource?.kind !== 'osm-facts' || !areaName || areaName === cityName) return a.description;
  const needle = ` in ${cityName}.`;
  if (!a.description.includes(needle) || a.description.includes(` in ${areaName}, `)) return a.description;
  return a.description.replace(needle, ` in ${areaName}, ${cityName}.`);
}

/** Older saved cities wrote this generic line; it isn't a real description. */
const LEGACY_GENERIC = /Listed on OpenStreetMap; details (?:come from its contributors|not yet verified)/;

/** True when the card text comes from a real source (not built from tags, not the old generic line). */
export function hasRealDescription(a: Pick<Attraction, 'description' | 'descriptionSource'>): boolean {
  if (a.descriptionSource) return a.descriptionSource.kind !== 'osm-facts';
  return !!a.description && !LEGACY_GENERIC.test(a.description);
}

/** "From Wikipedia", for the small credit under the text. */
export function textCredit(s: TextSource | undefined): string | undefined {
  if (!s) return undefined;
  switch (s.kind) {
    case 'wikipedia':
      return 'Text: Wikipedia';
    case 'wikivoyage':
      return 'Text: Wikivoyage';
    case 'wikidata':
      return 'Text: Wikidata';
    case 'osm':
      return 'Text: OpenStreetMap mapper';
    case 'osm-facts':
      return 'Built from OpenStreetMap details';
    case 'google':
      return 'Text: Google Maps';
    default:
      return undefined;
  }
}

/**
 * Wikipedia lead images are sometimes logos, coats of arms, maps or signs, not
 * a picture of the place. Those don't count as a photo.
 */
export function isLikelyNotAPhoto(url: string | undefined): boolean {
  if (!url) return true;
  const file = decodeURIComponent(url.split('?')[0]).toLowerCase();
  return /\.svg(\.png)?$|\.svg\/|logo|wordmark|coat[_ ]of[_ ]arms|wappen|escudo|blason|stemma|herb_|_seal|seal_of|flag[_ ]of|bandera|locator|location[_ ]map|map[_ ]of|[_ ]map\.|icon|signet|emblem|pictogram|route[_ ]?shield/.test(file);
}

/** Wikidata's one-line English description ("Gothic cathedral in Barcelona, Spain") as a card line, plus tag facts. */
export function fromWikidataDescription(desc: string, facts: string[] | undefined): string {
  const lead = capitalize(clean(desc)).replace(/\.?$/, '.');
  return facts?.length ? `${lead} ${capitalize(facts.map((f, i) => (i === 0 || /^[A-Z][a-z]+:/.test(f) ? f : f[0].toLowerCase() + f.slice(1))).join(', '))}.` : lead;
}

/** Wikidata descriptions that say nothing useful on a card. */
export function usefulWikidataDescription(desc: string | undefined): boolean {
  if (!desc || desc.length < 12) return false;
  return !/^(wikimedia|building|structure|place|item|human settlement|disambiguation)/i.test(desc.trim());
}
