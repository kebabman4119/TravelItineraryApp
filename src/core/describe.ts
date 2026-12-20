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

/** Short words that end in a period without ending the sentence ("St. Peter", "U.S. Route"). */
const ABBREV = /(?:\b(?:St|Ste|Sts|Dr|Mt|Mts|Ft|Ave|Av|Rd|Blvd|No|Nos|Nr|Jr|Sr|Mr|Mrs|Ms|Prof|Gen|Col|Capt|Rev|Fr|Sta|Sto|Bros|Inc|Co|Ltd|approx|ca|c|vs|etc|e\.g|i\.e|incl|est|op|vol|lit|transl|lat|pop|alt|ft|m|km|sq)|\b[A-Z]|\b(?:[A-Za-z]\.){1,3}[A-Za-z])\.$/;

/** Split text into sentences, without breaking at "St.", "U.S." or initials. */
export function sentences(text: string): string[] {
  const out: string[] = [];
  let cur = '';
  // A sentence ends at . ! ? or … (maybe followed by a closing quote or bracket) and a space.
  for (const part of clean(text).split(/(?<=[.!?…]["”’)\]]?)\s+/)) {
    cur = cur ? `${cur} ${part}` : part;
    const next = part;
    if (!ABBREV.test(next.replace(/["”’)\]]+$/, ''))) {
      out.push(cur);
      cur = '';
    }
  }
  if (cur) out.push(cur);
  return out;
}

/**
 * Sentences that are filing details rather than a reason to go: street
 * addresses, postcodes, coordinates, the old "details not yet verified" line.
 */
const TRIVIA = /official (?:street |postal )?address|\bits (?:current |street |official )?address\b|postal code|post ?code|zip code|coordinates|\b(?:is|was) assigned the address|listed on openstreetmap; details|^(?:it|the \w+(?: \w+)?) (?:is |was )?(?:located|situated|stands) at \d/i;

/** Drop asides: other-language names, "(also known as …)", unit conversions, ", also known as …,". */
const stripAsides = (s: string) =>
  s
    .replace(/\s*\([^()]*\)/g, '')
    // ", also known as Holy Rosary Cathedral," and ", formerly the X Foundation,"
    .replace(/,\s+(?:(?:also|commonly|now|formerly|often|sometimes|locally|simply|officially)\s+)?(?:known|referred to|called)\s+(?:collectively\s+)?as\s+[^,]+,/gi, '')
    .replace(/,\s+formerly\s+[^,]+,/gi, '')
    .replace(/\s+([,.;:])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();

/** Sentences that say why people go: what a place is known for, has, or is the biggest of. */
const STRONG_WHY = /\b(?:known|famous|renowned|celebrated|noted|remembered|loved|popular|praised|beloved) for\b|\b(?:colloquially|popularly|affectionately|widely) known as\b|\bnicknamed\b|\b(?:famous|iconic|renowned|landmark|masterpiece|must-see|UNESCO|World Heritage)\b|\bone of the (?:most|largest|oldest|best|tallest|biggest|finest)\b/i;
const KNOWN_FOR = /\bvenue\b|\b(?:known|famous|renowned|celebrated|noted|remembered|loved|popular|praised) for\b|\b(?:colloquially|popularly|affectionately|widely) known as\b|\b(?:famous|iconic|renowned|landmark|masterpiece|must-see|highlights?|attractions?|tourists?|visitors|pilgrims)\b|\bfeatures? (?:include|a|an|the)\b|\b(?:is |are )?home to\b|\b(?:houses|hosts|displays|exhibits|showcases|contains|holds|offers|overlooks)\b|\bcollections?\b|\bviews? (?:of|over|across)\b|\bone of the (?:most|largest|oldest|best|tallest|biggest|first|finest|few|last)\b|\b(?:largest|oldest|tallest|longest|biggest|best-preserved|best-known)\b|\bdesigned by\b|\bUNESCO\b|\bWorld Heritage\b/i;

/** "Located within the city's business district, the park's features…" -> "The park's features…" */
const dropLeadIn = (s: string) => {
  const m = s.match(/^(?:Located|Situated|Set|Lying|Nestled|Standing|Built|Opened|Founded|Completed) [^,]{3,90}, (.{40,})$/);
  return m ? capitalize(m[1]) : s;
};

const endWithStop = (s: string) => (/[.!?…]["”’)]?$/.test(s) ? s : `${s}.`);

/**
 * The short line under a card's name: what the place is, then what it is known
 * for, in whole sentences, never cut mid-word with "…".
 *
 * 1. The first sentence that isn't address trivia (street address, postcode,
 *    coordinates), without bracketed asides or "also known as …".
 * 2. The first later sentence that says why people go (famous for, home to,
 *    largest, designed by, views of, …); else Google's one-line summary when the
 *    user turned Google on (`knownFor`); else the next sentence if it fits.
 *
 * A very long sentence ends at its last clause break. The full text stays
 * under More.
 */
export function cardSummary(text: string | undefined, knownFor?: string, budget = 220): string {
  if (!text) return knownFor ? endWithStop(knownFor.trim()) : '';
  const all = sentences(text).map(stripAsides).filter(Boolean);
  const kept = all.filter((s) => !TRIVIA.test(s));
  const pool = kept.length ? kept : all;
  if (!pool.length) return knownFor ? endWithStop(knownFor.trim()) : '';
  const [first, ...rest] = pool;
  // Strong reasons first ("famous for", "one of the oldest"), then any reason, then Google's line.
  const candidates = [...rest.filter((s) => STRONG_WHY.test(s)), ...rest.filter((s) => KNOWN_FOR.test(s) && !STRONG_WHY.test(s))].map(dropLeadIn);
  if (knownFor && !KNOWN_FOR.test(first)) candidates.push(endWithStop(knownFor.trim()));
  for (const extra of candidates) {
    const b = shortenSentence(extra, 160);
    const a = shortenSentence(first, Math.max(90, budget - b.length - 1));
    // A strong reason may run a little longer: it is the point of the card.
    if (a.length + 1 + b.length <= budget + (STRONG_WHY.test(b) ? 50 : 10)) return `${a} ${b}`;
  }
  let out = shortenSentence(first, 200);
  for (const s of rest) {
    if (out.length + 1 + s.length > 150) break;
    out = `${out} ${s}`;
  }
  return out;
}

/** A sentence over `max` characters, or already cut with "…", ends at its last comma that leaves a full clause. */
function shortenSentence(s: string, max: number): string {
  if (s.length <= max && !s.endsWith('…')) return s;
  // "…, British Columbia,…": the source cut right after a clause.
  if (/,…$/.test(s) && s.length <= max + 40) return s.replace(/,…$/, '.');
  // A cut-off sentence may also end at the clause just before the cut, a little past `max`.
  const limits = s.endsWith('…') ? [max, max + 40] : [max];
  for (const limit of limits) {
    const head = s.slice(0, limit);
    for (let i = head.lastIndexOf(', '); i >= 90; i = head.lastIndexOf(', ', i - 1)) {
      const clause = head.slice(0, i);
      if (!/\b(?:and|or|of|the|a|an|in|at|by|with|to|for|from|on|as)$/i.test(clause)) return `${clause}.`;
    }
  }
  return s;
}
