/**
 * Neighborhood caution from a city's Wikivoyage "Stay safe" section. Pure logic;
 * the requests are made in src/data/sources/live/safetyGuide.ts.
 *
 * Rules, on purpose (same as crime.ts: cite, never invent):
 *  - An area gets "elevated" only when a sentence in the guide names it AND
 *    warns about it. The exact sentence is shown as the source.
 *  - An area gets "low" only when a sentence names it and calls it safe, with
 *    no warning about it anywhere in the guide.
 *  - The guide never sets "high" or "avoid", so it never changes routing.
 *    Travelers wrote it; it is not official data.
 *  - An area the guide doesn't name stays "unknown", but the badge says what
 *    was checked and quotes the guide's city-wide line instead of a blank.
 *  - Never lowers a level another source already set.
 */
import { plainText } from './wikivoyage';
import type { NeighborhoodFeature, StatusSource } from './types';

/** Safety fields of an area no source has been checked for yet. */
export const UNCHECKED_SAFETY = {
  visitorStatus: 'unknown',
  cautionLevel: 'unknown',
  cautionReason: 'No cited safety source for this area yet. Check local advice.',
  statusNote: 'Live area from OpenStreetMap. No travel advisory or tourism board has been checked for it, so no caution level is given.',
} as const;

export interface GuidePage {
  /** Wikivoyage page title, e.g. "Lisbon" or "Portland (Oregon)/Downtown". */
  title: string;
  /** Plain text of the page's "Stay safe" section. */
  text: string;
}

export interface SafetyGuide {
  /** The city's own page (first) and any district pages that have a "Stay safe" section. */
  pages: GuidePage[];
  /** Title of the city's own page, when known (district pages don't all use "City/District" titles). */
  main?: string;
}

/** Pure: the city's own page in the guide, if it has a "Stay safe" section. */
export const mainPage = (guide: SafetyGuide): GuidePage | undefined =>
  guide.main ? guide.pages.find((p) => p.title === guide.main) : guide.pages[0] && !guide.pages[0].title.includes('/') ? guide.pages[0] : undefined;

export const GUIDE_PUBLISHER = 'Wikivoyage (travel guide written by travelers, CC BY-SA)';
export const GUIDE_NOTE = 'Travelers wrote this guide; it is not official data. Conditions change: use your own judgment.';

export const guidePageUrl = (title: string) => `https://en.wikivoyage.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}#Stay_safe`;

/** Pure: the plain text of a page's level-2 "Stay safe" section (subsections included), or undefined. */
export function staySafeSection(wikitext: string): string | undefined {
  const start = /^==\s*Stay safe\s*==\s*$/im.exec(wikitext);
  if (!start) return undefined;
  const rest = wikitext.slice(start.index + start[0].length);
  const end = /^==[^=].*?[^=]==\s*$/m.exec(rest);
  let body = end ? rest.slice(0, end.index) : rest;
  // Pictures and boxes ({{listing}}, {{cautionbox}}, [[File:…|thumb|…]]) can span lines and nest: drop them whole.
  body = dropNested(body, '{{', '}}');
  body = dropNested(body, '[[', ']]', (inner) => /^\s*(file|image):/i.test(inner));
  body = body.replace(/<ref[^>]*\/>|<ref[^>]*>[\s\S]*?<\/ref>/g, '').replace(/^\s*[*#:]+\s*/gm, '\n'); // each list item on its own
  const paragraphs = body
    .split(/\n/)
    .filter((line) => !/^\s*=+.*=+\s*$/.test(line)) // sub-headings
    .join('\n')
    .split(/\n\s*\n/)
    .map(plainText)
    .map((p) => p.replace(/^[*#:;\s]+/, '').trim())
    .filter((p) => p.length >= 20);
  const text = paragraphs.join('\n\n').trim();
  return text.length >= 40 ? text : undefined;
}

/** Pure: removes every `open … close` block (with nesting), or only those whose inside passes `which`. */
function dropNested(text: string, open: string, close: string, which: (inner: string) => boolean = () => true): string {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const at = text.indexOf(open, i);
    if (at === -1) return out + text.slice(i);
    let depth = 0;
    let j = at;
    for (; j < text.length; j++) {
      if (text.startsWith(open, j)) {
        depth++;
        j += open.length - 1;
      } else if (text.startsWith(close, j)) {
        depth--;
        j += close.length - 1;
        if (depth === 0) break;
      }
    }
    const inner = text.slice(at + open.length, j - close.length + 1);
    out += text.slice(i, at) + (which(inner) ? '' : text.slice(at, j + 1));
    i = j + 1;
  }
  return out;
}

/** Pure: split text into sentences. */
export function sentences(text: string): string[] {
  return text
    .split(/\n+/)
    .flatMap((p) => p.split(/(?<=[.!?])\s+(?=["'(\[]?[A-Z0-9])/))
    .map((s) => s.trim())
    .filter((s) => s.length >= 15);
}

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Words that are never a usable area name on their own. */
const GENERIC = new Set([
  'north', 'south', 'east', 'west', 'central', 'centre', 'center', 'city', 'town', 'old', 'new', 'district', 'the', 'park',
  'village', 'port', 'harbour', 'harbor', 'station', 'beach', 'downtown', 'uptown', 'midtown', 'inner', 'outer', 'upper', 'lower',
]);

/** Pure: the names a sentence could use for an area ("Old Town/Chinatown" -> both; "Cedofeita, Santo Ildefonso e Sé" -> each). */
export function areaNameParts(name: string): string[] {
  const whole = norm(name);
  const parts = name
    .replace(/^(uni[aã]o das freguesias de|uni[aã]o de freguesias de|freguesia de|katastralgemeinde|london borough of|royal borough of|quartier|borough of|district of)\s+/i, '')
    .split(/\s*(?:\/|,|;|&|\+|–|—|\s-\s|\band\b|\be\b|\by\b|\bet\b|\bund\b)\s*/i)
    .map(norm)
    .filter((p) => p.length >= 4 && !GENERIC.has(p));
  const out = new Set<string>();
  if (whole.length >= 4 && !GENERIC.has(whole)) out.add(whole);
  for (const p of parts) out.add(p);
  return [...out];
}

export function mentions(sentence: string, name: string): boolean {
  const s = ` ${norm(sentence)} `;
  return areaNameParts(name).some((p) => s.includes(` ${p} `));
}

/** A sentence warns when it uses one of these. */
const WARN =
  /\b(avoid\w*|careful|caution\w*|wary|beware|mugg\w*|robber\w*|robbed|pickpocket\w*|theft|thie(f|ves)|crime\w*|criminal\w*|danger\w*|unsafe|dodgy|sketchy|seedy|rough\w*|drugs?|dealers?|prostitut\w*|notorious|insecur\w*|violen\w*|problem\w*|scams?|assault\w*|gangs?|harass\w*|stay clear|steer clear|keep away|stay away|not advised|best not|trouble)\b/i;
const WARN_ALL = new RegExp(WARN.source, 'gi');
const NIGHT = /\b(night\w*|after dark|late|evening\w*|after \d{1,2} ?(am|pm)|\d{1,2} ?am)\b/i;
const SAFE = /\b(safe|safer|very safe|quite safe|perfectly safe)\b/i;

export interface AreaFinding {
  level: 'elevated' | 'low';
  atNight: boolean;
  sentence: string;
  page: string;
}

/** Pure: what the guide says about one area, if anything. A warning anywhere wins over "safe". */
export function findingFor(guide: SafetyGuide, areaName: string): AreaFinding | undefined {
  let safe: AreaFinding | undefined;
  let warn: (AreaFinding & { score: number }) | undefined;
  for (const page of guide.pages) {
    for (const s of sentences(page.text)) {
      if (!mentions(s, areaName)) continue;
      const score = s.match(WARN_ALL)?.length ?? 0;
      if (score) {
        // The sentence with the most warning words, so a passing mention ("riots have become rare") loses to a real warning.
        if (!warn || score > warn.score) warn = { level: 'elevated', atNight: NIGHT.test(s), sentence: s, page: page.title, score };
        continue;
      }
      if (!safe && SAFE.test(s) && !/\bnot (very |always |entirely )?safe\b|\bunsafe\b/i.test(s)) safe = { level: 'low', atNight: false, sentence: s, page: page.title };
    }
  }
  if (warn) return { level: warn.level, atNight: warn.atNight, sentence: warn.sentence, page: warn.page };
  return safe;
}

/** Pure: the guide's opening line about the city as a whole, for areas it doesn't name. */
export function cityLine(guide: SafetyGuide, max = 180): string | undefined {
  const main = mainPage(guide);
  const all = main ? sentences(main.text) : [];
  const first = all.find((x) => SAFE.test(x) || WARN.test(x)) ?? all[0];
  if (!first) return undefined;
  return first.length <= max ? first : `${first.slice(0, max - 1).replace(/\s+\S*$/, '')}…`;
}

const clip = (s: string, max = 320) => (s.length <= max ? s : `${s.slice(0, max - 1).replace(/\s+\S*$/, '')}…`);

/**
 * Pure: writes what the guide says onto the areas. `guide` undefined means the
 * city has no Wikivoyage safety section; unrated areas then say so plainly.
 */
export function applyGuide(areas: NeighborhoodFeature[], guide: SafetyGuide | undefined, cityName: string, today = new Date().toISOString().slice(0, 10)): void {
  const line = guide && cityLine(guide);
  for (const f of areas) {
    const p = f.properties;
    const finding = guide ? findingFor(guide, p.name) : undefined;
    if (finding) {
      const source: StatusSource = {
        publisher: GUIDE_PUBLISHER,
        title: `${finding.page}: Stay safe`,
        url: guidePageUrl(finding.page),
        accessed: today,
        supports: clip(finding.sentence),
      };
      const others = p.statusSources.filter((s) => s.publisher !== GUIDE_PUBLISHER);
      if (finding.level === 'elevated') {
        if (p.cautionLevel !== 'high') p.cautionLevel = 'elevated';
        if (p.visitorStatus === 'unknown') p.visitorStatus = 'fine';
        p.cautionReason = finding.atNight ? 'The travel guide warns about this area, mainly at night' : 'The travel guide warns about this area';
        p.statusNote = `Wikivoyage's ${finding.page} guide says: "${clip(finding.sentence)}" ${GUIDE_NOTE}`;
        p.statusSources = [source, ...others];
      } else if (p.cautionLevel === 'unknown') {
        p.cautionLevel = 'low';
        p.visitorStatus = 'fine';
        p.cautionReason = 'The travel guide calls this area safe';
        p.statusNote = `Wikivoyage's ${finding.page} guide says: "${clip(finding.sentence)}" ${GUIDE_NOTE}`;
        p.statusSources = [source, ...others];
      }
      continue;
    }
    if (p.cautionLevel !== 'unknown') continue; // another source already rated it
    if (guide) {
      const page = guide.main ?? guide.pages[0].title;
      p.cautionReason = `No warnings name this area in the ${cityName} travel guide.${line ? ` City-wide: "${line}"` : ''}`;
      p.statusNote = `Checked Wikivoyage's ${page} "Stay safe" section: it doesn't mention ${p.name}. Not being mentioned doesn't mean risk-free. ${GUIDE_NOTE}`;
      p.statusSources = [
        {
          publisher: GUIDE_PUBLISHER,
          title: `${page}: Stay safe`,
          url: guidePageUrl(page),
          accessed: today,
          supports: line ? `Names no concerns for ${p.name}. City-wide: "${line}"` : `Names no concerns for ${p.name}.`,
        },
      ];
    } else {
      p.cautionReason = 'No travel guide or crime source covers this area yet. See the country travel advice and check local advice.';
      p.statusNote = `Checked Wikivoyage for ${cityName}: it has no "Stay safe" section. No official crime data covers this city in the app yet, so no caution level is given.`;
      p.statusSources = [];
    }
  }
}

/** Pure: an "unknown" area whose sources were checked and name no concern. */
export const checkedNoWarning = (p: { cautionLevel: string; statusSources: unknown[] }) => p.cautionLevel === 'unknown' && p.statusSources.length > 0;
