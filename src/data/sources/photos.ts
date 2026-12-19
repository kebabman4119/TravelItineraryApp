/**
 * Photos and descriptions for places that still lack one, from free keyless
 * sources, looked up in the background so the deck never waits:
 *  1. Wikidata's main image (P18) for places OpenStreetMap links to Wikidata.
 *  2. Wikivoyage city guides: a listing with the same name close by gives text
 *     (and sometimes a photo).
 *  3. An English Wikipedia article with the same name right next to the place.
 *  4. A Wikimedia Commons photo: the place's own Commons category, or one taken
 *     right there whose file name names the place.
 *  5. Optional (EXPO_PUBLIC_MAPILLARY_TOKEN): a street-level picture near the
 *     place, labelled "Street view near here".
 *  6. A Commons photo taken within 40 m, labelled "Photo taken near here".
 * Alongside, how famous each place with a Wikidata item is (core/fame.ts), so
 * the big sights can come first in the deck.
 * Places are looked up in deck order (sights first), results are saved on the
 * device and swapped in every few places. Nothing found? The card keeps its
 * category illustration and the line built from OpenStreetMap details.
 */
import { hasRealDescription, withArea } from '../../core/describe';
import { markTouristy, parseWikidataFame, wikidataFameUrl } from '../../core/fame';
import {
  articleSearchUrl, commonsCategoryUrl, commonsNearUrl, parseCommonsCategory, parseCommonsNearby, parseWikidataCategories, NEAR_HERE, mapillaryUrl, parseArticleSearch, parseCommonsNear, parseMapillary, parseWikidataImages,
  filePathUrl, wikidataImagesUrl, type PhotoHit, type TextHit,
} from '../../core/photos';
import { guidesNearUrl, matchListing, pageUrl, parseGuidesNear, parseListings, parseWikitexts, wikitextUrl, type Listing } from '../../core/wikivoyage';
import type { Attraction, Destination, NeighborhoodFeature } from '../../core/types';
import { commonsPhoto } from '../../core/photos';
import { classify, runOverpass, tagsByIdQuery, textFields, type OsmElement, type WikiRef } from './live/overpass';
import { cleanExtract, wikiSummaries } from './live/wikipedia';
import { applyWikiText } from './live/liveCity';
import { config } from '../../services/config';
import { fetchJson } from '../../services/http';
import { loadJson, saveJson } from '../../services/storage';

export interface MediaHit {
  photo?: PhotoHit;
  text?: TextHit;
  /**
   * For places saved before cards had these (older saved or shipped cities):
   * facts, lookup ids and a line built from map details or Wikidata, re-read
   * from the place's OSM tags.
   */
  fields?: Pick<Attraction, 'facts' | 'wikidata' | 'commonsCategory'> & { built?: Pick<Attraction, 'description' | 'descriptionSource'> };
  /** Wikipedia languages with an article on the place (see core/fame.ts). */
  fame?: number;
}

interface MediaCache {
  /** 2 added text, 3 added more photo sources and upgrades of older places; older caches are looked up again. */
  v?: 2 | 3;
  fetchedAt: string;
  found: Record<string, PhotoHit | MediaHit>;
  /** Ids already looked up (hit or miss), so a miss isn't retried on every launch. */
  tried: string[];
}

const key = (destinationId: string) => `photos:${destinationId}`;
export const MEDIA_TUNING = {
  retryAfterDays: 30,
  /** Most places looked up per city per session. */
  maxLookups: 160,
  parallel: 2,
  /** Swap results into the deck after this many places. */
  emitEvery: 8,
  /** Wikivoyage guide pages read per city (the city and nearby districts). */
  maxGuidePages: 12,
};

type Listener = (destinationId: string) => void;
const listeners = new Set<Listener>();
const running = new Map<string, Promise<void>>();
export const subscribePhotoUpdates = (fn: Listener) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
const emit = (id: string) => listeners.forEach((fn) => fn(id));
export const isFindingPhotos = (id: string) => running.has(id);
export const waitForPhotos = (id: string) => running.get(id) ?? Promise.resolve();
/** Ids already queued this session, per city, so new places (restaurants arriving later) still get looked up. */
const attempted = new Map<string, Set<string>>();
export function resetPhotoSession() {
  attempted.clear();
}

const asHit = (v: PhotoHit | MediaHit | undefined): MediaHit | undefined => (!v ? undefined : 'url' in v ? { photo: v as PhotoHit } : (v as MediaHit));

export interface AreaContext {
  cityName: string;
  areaName: (neighborhoodId: string) => string | undefined;
}

/** Pure: put found photos and texts onto places that have none. Real texts are never replaced. */
export function applyMedia(attractions: Attraction[], found: Record<string, PhotoHit | MediaHit>, area?: AreaContext): Attraction[] {
  return markTouristy(attractions.map((a) => {
    const hit = asHit(found[a.id]);
    if (!hit) return a;
    let out = a;
    if (hit.fame !== undefined && a.fame === undefined) out = { ...out, fame: hit.fame };
    if (hit.fields) {
      const f = hit.fields;
      out = { ...out, facts: out.facts ?? f.facts, wikidata: out.wikidata ?? f.wikidata, commonsCategory: out.commonsCategory ?? f.commonsCategory };
      if (f.built && !hasRealDescription(out)) {
        out = { ...out, ...f.built };
        if (area && out.neighborhoodId) out = { ...out, description: withArea(out, area.areaName(out.neighborhoodId), area.cityName) };
      }
    }
    if (hit.photo && !a.photoUrl) {
      out = { ...out, photoUrl: hit.photo.url, photoCredit: hit.photo.credit, photoPage: hit.photo.page, photoKind: hit.photo.credit.startsWith('Street view') || hit.photo.credit === NEAR_HERE ? 'nearby' : undefined };
    }
    if (hit.text && !hasRealDescription(a) && out.descriptionSource?.kind !== 'wikidata') out = { ...out, description: hit.text.text, descriptionSource: { kind: hit.text.kind, url: hit.text.url } };
    return out;
  }));
}
/** Kept for older callers and tests. */
export const applyPhotos = applyMedia;

const needsMedia = (a: Attraction) => !a.photoUrl || !hasRealDescription(a);
/** Fame is one small request per 40 places, so it is asked for every place with a Wikidata item that lacks it. */
const needsFame = (a: Attraction) => !!a.wikidata && a.fame === undefined;

/** Deck order, roughly: sights before restaurants and bars, each in the order the city listed them. */
function byPriority(xs: Attraction[]): Attraction[] {
  const food = (a: Attraction) => (a.categories[0] === 'food' || a.categories[0] === 'nightlife' ? 1 : 0);
  return xs.map((a, i) => ({ a, i })).sort((x, y) => food(x.a) - food(y.a) || x.i - y.i).map((x) => x.a);
}

/** Saved photos and texts applied now; a background lookup fills in the rest (see `subscribePhotoUpdates`). */
export async function withPhotos(
  destination: Pick<Destination, 'id' | 'center'> & Partial<Pick<Destination, 'name'>> | string,
  attractions: Attraction[],
  neighborhoods?: NeighborhoodFeature[],
): Promise<Attraction[]> {
  const dest = typeof destination === 'string' ? { id: destination, center: undefined, name: undefined } : destination;
  const names = new Map((neighborhoods ?? []).map((f) => [f.properties.id, f.properties.name]));
  const area: AreaContext | undefined = dest.name ? { cityName: dest.name, areaName: (id) => names.get(id) } : undefined;
  const cache = await loadJson<MediaCache>(key(dest.id));
  const stale = !cache || Date.now() - Date.parse(cache.fetchedAt) > MEDIA_TUNING.retryAfterDays * 86_400_000;
  const applied = applyMedia(attractions, cache?.found ?? {}, area);
  // Older caches didn't try every source yet: look again for places still missing something.
  const current = cache?.v === 3;
  const seen = attempted.get(dest.id) ?? new Set<string>();
  const todo = byPriority(applied.filter((a) => needsMedia(a) && !seen.has(a.id) && (stale || !current || !cache!.tried.includes(a.id))));
  const fameTodo = applied.filter((a) => needsFame(a) && !seen.has(`fame:${a.id}`));
  if ((todo.length || fameTodo.length) && !running.has(dest.id)) {
    attempted.set(dest.id, seen);
    todo.slice(0, MEDIA_TUNING.maxLookups).forEach((a) => seen.add(a.id));
    fameTodo.forEach((a) => seen.add(`fame:${a.id}`));
    const job = lookup(dest.id, dest.center, dest.name, todo.slice(0, MEDIA_TUNING.maxLookups), stale ? undefined : cache, fameTodo)
      .catch(() => undefined)
      .finally(() => {
        running.delete(dest.id);
        emit(dest.id);
      });
    running.set(dest.id, job);
  }
  return applied;
}

const chunk = <T,>(xs: T[], n: number): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

async function wikivoyageListings(center: { lat: number; lng: number }): Promise<Listing[]> {
  try {
    const titles = parseGuidesNear(await fetchJson(guidesNearUrl(center), {}, 15_000)).slice(0, MEDIA_TUNING.maxGuidePages);
    const pages = await Promise.all(
      chunk(titles, 4).map((batch) => fetchJson(wikitextUrl(batch), {}, 20_000).then(parseWikitexts, () => [])),
    );
    return pages.flat().flatMap((p) => parseListings(p.text, p.title));
  } catch {
    return [];
  }
}

/**
 * Places saved before cards had facts and lookup ids: re-read their OSM tags
 * (one small Overpass query for the whole city), rebuild the line from map
 * details, and add Wikipedia or Wikidata text and photos.
 */
async function upgradeOlder(todo: Attraction[], cityName: string, put: (id: string, h: MediaHit) => void): Promise<string[]> {
  const older = todo.filter((a) => !a.facts && a.source.kind === 'osm-overpass' && a.source.ref);
  if (!older.length) return [];
  let elements: OsmElement[];
  try {
    elements = await runOverpass(tagsByIdQuery(older.map((a) => a.source.ref!)), 60_000);
  } catch {
    // Busy servers: the places keep what they have (photos still come from the other sources) and are tried again next time.
    return older.map((a) => a.id);
  }
  const tagsOf = new Map(elements.map((e) => [`${e.type}/${e.id}`, e.tags ?? {}]));
  const refs = new Map<string, WikiRef>();
  const upgraded: Attraction[] = [];
  for (const a of older) {
    const tags = tagsOf.get(a.source.ref!);
    const kind = tags && classify(tags);
    if (!tags || !kind) continue;
    const f = textFields(tags, kind, cityName, a.source.ref!);
    const photo = !a.photoUrl ? commonsPhoto(tags) : undefined;
    put(a.id, { fields: { facts: f.facts, wikidata: f.wikidata, commonsCategory: f.commonsCategory, built: { description: f.description, descriptionSource: f.descriptionSource } }, ...(photo ? { photo } : {}) });
    if (tags.wikipedia || tags.wikidata) refs.set(a.id, { wikipedia: tags.wikipedia, wikidata: tags.wikidata });
    upgraded.push({ ...a, ...f, description: hasRealDescription(a) ? a.description : f.description, descriptionSource: hasRealDescription(a) ? a.descriptionSource : f.descriptionSource });
  }
  if (!refs.size) return [];
  const wdText = new Map<string, string>();
  const sums = await wikiSummaries(refs, wdText);
  const copies = upgraded.map((a) => ({ ...a }));
  applyWikiText(copies, sums, wdText);
  for (const c of copies) {
    const before = upgraded.find((u) => u.id === c.id)!;
    if (c.descriptionSource?.kind === 'wikipedia' && before.descriptionSource?.kind !== 'wikipedia') put(c.id, { text: { text: c.description, kind: 'wikipedia', url: c.descriptionSource.url! } });
    else if (c.descriptionSource?.kind === 'wikidata') put(c.id, { fields: { facts: c.facts, wikidata: c.wikidata, commonsCategory: c.commonsCategory, built: { description: c.description, descriptionSource: c.descriptionSource } } });
    if (c.photoUrl && !before.photoUrl) put(c.id, { photo: { url: c.photoUrl, page: c.photoPage ?? '', credit: c.photoCredit ?? 'Image via Wikipedia' } });
  }
  return [];
}

async function lookup(destinationId: string, center: { lat: number; lng: number } | undefined, cityName: string | undefined, todoIn: Attraction[], base?: MediaCache, fameTodo: Attraction[] = []): Promise<void> {
  const cache: MediaCache = { v: 3, fetchedAt: base?.fetchedAt ?? new Date().toISOString(), found: { ...(base?.found ?? {}) }, tried: [...(base?.tried ?? [])] };
  const get = (id: string): MediaHit => asHit(cache.found[id]) ?? {};
  const put = (id: string, h: MediaHit) => (cache.found[id] = { ...get(id), ...h });
  const retryLater = cityName ? await upgradeOlder(todoIn, cityName, put) : [];
  // Lookups below use the upgraded places (Wikidata ids, Commons categories, built lines).
  const todo = applyMedia(todoIn, cache.found);
  const hasPhoto = (a: Attraction) => !!a.photoUrl || !!get(a.id).photo;
  const hasText = (a: Attraction) => hasRealDescription(a) || !!get(a.id).text;
  let sinceEmit = 0;
  const progress = async (force = false) => {
    if (!force && ++sinceEmit < MEDIA_TUNING.emitEvery) return;
    sinceEmit = 0;
    await saveJson(key(destinationId), cache);
    emit(destinationId);
  };

  // Fame first: a few requests for the whole city, and it decides which cards lead the deck.
  if (fameTodo.length) {
    const fames = await Promise.all(
      chunk([...new Set(fameTodo.map((a) => a.wikidata!))], 40).map((ids) => fetchJson(wikidataFameUrl(ids), {}, 20_000).then(parseWikidataFame, () => new Map<string, number>())),
    );
    const byQid = new Map(fames.flatMap((m) => [...m]));
    for (const a of fameTodo) {
      const n = byQid.get(a.wikidata!);
      if (n !== undefined) put(a.id, { fame: n });
    }
    await progress(true);
  }
  if (!todo.length) return;

  // 1 and 2 are a handful of requests for the whole city; run them together.
  const withQid = todo.filter((a) => a.wikidata && !hasPhoto(a));
  const [claims, listings] = await Promise.all([
    Promise.all(
      chunk(withQid.map((a) => a.wikidata!), 40).map((ids) =>
        fetchJson(wikidataImagesUrl(ids), {}, 20_000).then(
          (j) => ({ photos: parseWikidataImages(j), cats: parseWikidataCategories(j) }),
          () => ({ photos: new Map<string, PhotoHit>(), cats: new Map<string, string>() }),
        ),
      ),
    ),
    center ? wikivoyageListings(center) : Promise.resolve([] as Listing[]),
  ]);
  const byQid = new Map(claims.flatMap((c) => [...c.photos]));
  const catByQid = new Map(claims.flatMap((c) => [...c.cats]));
  const category = new Map<string, string>();
  for (const a of todo) {
    const c = a.commonsCategory ?? (a.wikidata ? catByQid.get(a.wikidata) : undefined);
    if (c) category.set(a.id, c);
  }
  for (const a of withQid) {
    const p = byQid.get(a.wikidata!);
    if (p) put(a.id, { photo: p });
  }
  for (const a of todo) {
    if (hasText(a) && hasPhoto(a)) continue;
    const l = matchListing(listings, a);
    if (!l) continue;
    if (!hasText(a) && l.content.length >= 30) put(a.id, { text: { text: cleanExtract(l.content), kind: 'wikivoyage', url: pageUrl(l.page) } });
    if (!hasPhoto(a) && l.image && /\.(jpe?g|png|webp)$/i.test(l.image)) {
      put(a.id, { photo: { url: filePathUrl(l.image), page: `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(l.image.replace(/ /g, '_'))}`, credit: 'Image via Wikimedia Commons' } });
    }
  }
  await progress(true);

  // 3 to 5: one place at a time (a few in parallel), in deck order.
  const queue = todo.filter((a) => !(hasText(a) && hasPhoto(a)));
  const done = new Set(todo.filter((a) => !queue.includes(a)).map((a) => a.id));
  let failures = 0;
  const worker = async () => {
    for (let a = queue.shift(); a; a = queue.shift()) {
      try {
        const cat = category.get(a.id);
        if (cat && !hasPhoto(a)) {
          const c = parseCommonsCategory(await fetchJson(commonsCategoryUrl(cat), {}, 12_000));
          if (c) put(a.id, { photo: c });
        }
        const art = parseArticleSearch(await fetchJson(articleSearchUrl(a.location.lat, a.location.lng), {}, 12_000), a.name, (s) => cleanExtract(s));
        if (art.photo && !hasPhoto(a)) put(a.id, { photo: art.photo });
        if (art.text && !hasText(a)) put(a.id, { text: art.text });
        let near: PhotoHit | undefined;
        if (!hasPhoto(a)) {
          const json = await fetchJson(commonsNearUrl(a.location.lat, a.location.lng), {}, 12_000);
          const c = parseCommonsNear(json, a.name);
          if (c) put(a.id, { photo: c });
          else near = parseCommonsNearby(json, a.location);
        }
        if (!hasPhoto(a) && config.mapillaryToken) {
          const m = parseMapillary(await fetchJson(mapillaryUrl(a.location.lat, a.location.lng, config.mapillaryToken), {}, 12_000));
          if (m) put(a.id, { photo: m });
        }
        // Last resort before the illustration: a photo taken right at the spot, labelled as such.
        if (!hasPhoto(a) && near) put(a.id, { photo: near });
        done.add(a.id);
      } catch {
        // Offline or busy: leave it for next time rather than recording a miss.
        failures++;
        if (failures > 6) queue.length = 0;
      }
      await progress();
    }
  };
  await Promise.all(Array.from({ length: MEDIA_TUNING.parallel }, worker));
  retryLater.forEach((id) => done.delete(id));
  cache.tried = [...new Set([...cache.tried, ...done])];
  await saveJson(key(destinationId), cache);
}
