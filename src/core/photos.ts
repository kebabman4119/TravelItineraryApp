/**
 * Finding a real photo for a place without inventing anything: only Wikimedia
 * Commons files that OpenStreetMap points to, and Wikipedia articles whose title
 * matches the place's name and that sit right next to it. Pure helpers.
 */
import { isLikelyNotAPhoto } from './describe';

export interface PhotoHit {
  url: string;
  /** Page with the photo's author and license. */
  page: string;
  credit: string;
}

const COMMONS = 'https://commons.wikimedia.org/wiki/';

/** Special:FilePath redirects to the image file at a given width. No API call needed. */
export const filePathUrl = (file: string) => `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file.replace(/ /g, '_'))}?width=640`;

/** A photo from the `wikimedia_commons` or `image` tags, if they name a Commons file. Anything else is ignored (unknown license). */
export function commonsPhoto(tags: Record<string, string | undefined>): PhotoHit | undefined {
  const candidates = [tags.wikimedia_commons, tags.image];
  for (const raw of candidates) {
    if (!raw) continue;
    let file: string | undefined;
    const first = raw.split(';')[0].trim();
    if (/^File:/i.test(first)) file = first.replace(/^File:/i, '');
    else {
      const m = first.match(/^https?:\/\/commons\.wikimedia\.org\/wiki\/File:(.+)$/i);
      if (m) file = decodeURIComponent(m[1]);
    }
    if (file && /\.(jpe?g|png|webp|gif)$/i.test(file)) {
      return { url: filePathUrl(file), page: `${COMMONS}File:${encodeURIComponent(file.replace(/ /g, '_'))}`, credit: 'Image via Wikimedia Commons' };
    }
  }
  return undefined;
}

const norm = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').replace(/^(the|a|an|le|la|el|il|der|die|das) /, '').trim();

/** True if a Wikipedia title is the same place as an attraction's name (not just a nearby one). */
export function nameMatches(attractionName: string, articleTitle: string): boolean {
  const a = norm(attractionName);
  const t = norm(articleTitle);
  if (!a || !t) return false;
  if (a === t) return true;
  const [short, long] = a.length <= t.length ? [a, t] : [t, a];
  // One contains the other as whole words, and the shorter one is a real name, not a single common word.
  return short.length >= 6 && new RegExp(`(^| )${short.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( |$)`).test(long);
}

export function geosearchUrl(lat: number, lng: number, radiusMeters = 150, lang = 'en'): string {
  const q = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    origin: '*',
    generator: 'geosearch',
    ggscoord: `${lat}|${lng}`,
    ggsradius: String(radiusMeters),
    ggslimit: '8',
    prop: 'pageimages',
    piprop: 'thumbnail',
    pithumbsize: '640',
  });
  return `https://${lang}.wikipedia.org/w/api.php?${q.toString()}`;
}

interface GeoJson {
  query?: { pages?: { title: string; thumbnail?: { source: string } }[] };
}

/** The article with a photo whose title matches the place's name, if any. */
export function parseGeosearch(json: unknown, attractionName: string, lang = 'en'): PhotoHit | undefined {
  const pages = (json as GeoJson)?.query?.pages ?? [];
  const hit = pages.find((p) => p.thumbnail?.source && nameMatches(attractionName, p.title));
  if (!hit?.thumbnail) return undefined;
  return {
    url: hit.thumbnail.source,
    page: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(hit.title.replace(/ /g, '_'))}`,
    credit: 'Image via Wikipedia',
  };
}

// ---------- More free sources (used by the background lookup in src/data/sources/photos.ts) ----------

const api = (host: string, params: Record<string, string>) => `https://${host}/w/api.php?${new URLSearchParams({ format: 'json', formatversion: '2', origin: '*', ...params }).toString()}`;

/** A text found for a place, with where it came from. */
export interface TextHit {
  text: string;
  kind: 'wikipedia' | 'wikivoyage';
  url: string;
}

/** English Wikipedia articles near a point, with their lead photo and first sentences. */
export function articleSearchUrl(lat: number, lng: number, radiusMeters = 150): string {
  return api('en.wikipedia.org', {
    action: 'query',
    generator: 'geosearch',
    ggscoord: `${lat}|${lng}`,
    ggsradius: String(radiusMeters),
    ggslimit: '8',
    prop: 'pageimages|extracts',
    piprop: 'thumbnail',
    pithumbsize: '640',
    exintro: '1',
    explaintext: '1',
    exsentences: '3',
    exlimit: '8',
  });
}

interface ArticleJson {
  query?: { pages?: { title: string; extract?: string; thumbnail?: { source: string } }[] };
}

/** The nearby article that is this place (same name), with its photo and text. `clean` trims the text. */
export function parseArticleSearch(json: unknown, attractionName: string, clean: (s: string) => string): { photo?: PhotoHit; text?: TextHit } {
  const page = ((json as ArticleJson)?.query?.pages ?? []).find((p) => nameMatches(attractionName, p.title));
  if (!page) return {};
  const url = `https://en.wikipedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, '_'))}`;
  const thumb = page.thumbnail?.source;
  return {
    photo: thumb && !isLikelyNotAPhoto(thumb) ? { url: thumb, page: url, credit: 'Image via Wikipedia' } : undefined,
    text: page.extract && page.extract.length >= 30 ? { text: clean(page.extract), kind: 'wikipedia', url } : undefined,
  };
}

/** Photos on Wikimedia Commons taken within a few dozen meters of a point. */
export function commonsNearUrl(lat: number, lng: number, radiusMeters = 80): string {
  return api('commons.wikimedia.org', {
    action: 'query',
    generator: 'geosearch',
    ggsnamespace: '6',
    ggscoord: `${lat}|${lng}`,
    ggsradius: String(radiusMeters),
    ggslimit: '30',
    prop: 'imageinfo|coordinates',
    iiprop: 'url',
    iiurlwidth: '640',
  });
}

interface CommonsJson {
  query?: { pages?: { title: string; imageinfo?: { thumburl?: string; descriptionurl?: string }[]; coordinates?: { lat: number; lon: number }[] }[] };
}

const isPhotoFile = (title: string) => /\.(jpe?g|png|webp)$/i.test(title) && !isLikelyNotAPhoto(title);

/**
 * The Commons photo taken closest to the place (within `maxMeters`), when none
 * names it. Labelled "Photo taken near here": it shows the spot, maybe not the place.
 */
export function parseCommonsNearby(json: unknown, at: { lat: number; lng: number }, maxMeters = 40): PhotoHit | undefined {
  let best: { p: PhotoHit; d: number } | undefined;
  for (const p of (json as CommonsJson)?.query?.pages ?? []) {
    const info = p.imageinfo?.[0];
    const c = p.coordinates?.[0];
    if (!info?.thumburl || !c || !isPhotoFile(p.title)) continue;
    const dy = (c.lat - at.lat) * 111_320;
    const dx = (c.lon - at.lng) * 111_320 * Math.cos((at.lat * Math.PI) / 180);
    const d = Math.hypot(dx, dy);
    if (d > maxMeters || (best && best.d <= d)) continue;
    best = { d, p: { url: info.thumburl, page: info.descriptionurl ?? `${COMMONS}${encodeURIComponent(p.title.replace(/ /g, '_'))}`, credit: NEAR_HERE } };
  }
  return best?.p;
}
export const NEAR_HERE = 'Photo taken near here · Wikimedia Commons';

/** "Category:Palácio da Bolsa" from OSM's wikimedia_commons tag, if it names a category. */
export function commonsCategory(tags: Record<string, string | undefined>): string | undefined {
  const raw = tags.wikimedia_commons?.split(';')[0].trim();
  const m = raw?.match(/^Category:(.+)$/i);
  return m ? m[1].trim() : undefined;
}

/** Photos filed in a Commons category (a place's own category holds pictures of it). */
export function commonsCategoryUrl(category: string): string {
  return api('commons.wikimedia.org', {
    action: 'query',
    generator: 'categorymembers',
    gcmtitle: `Category:${category}`,
    gcmtype: 'file',
    gcmlimit: '15',
    prop: 'imageinfo',
    iiprop: 'url',
    iiurlwidth: '640',
  });
}

/** The first real photo in the category (not a logo, map or drawing). */
export function parseCommonsCategory(json: unknown): PhotoHit | undefined {
  const pages = ((json as CommonsJson)?.query?.pages ?? []).slice().sort((x, y) => x.title.localeCompare(y.title));
  for (const p of pages) {
    const info = p.imageinfo?.[0];
    if (!info?.thumburl || !isPhotoFile(p.title)) continue;
    return { url: info.thumburl, page: info.descriptionurl ?? `${COMMONS}${encodeURIComponent(p.title.replace(/ /g, '_'))}`, credit: 'Image via Wikimedia Commons' };
  }
  return undefined;
}

/**
 * A nearby Commons photo whose file name names this place ("Livraria Lello 2019.jpg").
 * A photo that is only nearby is not used: it could show anything.
 */
export function parseCommonsNear(json: unknown, attractionName: string): PhotoHit | undefined {
  for (const p of (json as CommonsJson)?.query?.pages ?? []) {
    const info = p.imageinfo?.[0];
    const title = p.title.replace(/^File:/, '').replace(/\.[a-z0-9]{2,5}$/i, '');
    if (!info?.thumburl || !/\.(jpe?g|png|webp)$/i.test(p.title) || isLikelyNotAPhoto(p.title)) continue;
    if (!nameMatches(attractionName, title)) continue;
    return { url: info.thumburl, page: info.descriptionurl ?? `${COMMONS}${encodeURIComponent(p.title.replace(/ /g, '_'))}`, credit: 'Image via Wikimedia Commons' };
  }
  return undefined;
}

/** Wikidata items' main image (property P18). */
export function wikidataImagesUrl(qids: string[]): string {
  return `https://www.wikidata.org/w/api.php?${new URLSearchParams({ action: 'wbgetentities', format: 'json', origin: '*', ids: qids.join('|'), props: 'claims' }).toString()}`;
}

type Claim = { mainsnak?: { datavalue?: { value?: string } } }[];
interface ClaimsJson {
  entities?: Record<string, { claims?: { P18?: Claim; P373?: Claim } }>;
}

/** Each item's Commons category (P373), for items whose main image is missing. */
export function parseWikidataCategories(json: unknown): Map<string, string> {
  const out = new Map<string, string>();
  for (const [id, e] of Object.entries((json as ClaimsJson)?.entities ?? {})) {
    const cat = e.claims?.P373?.[0]?.mainsnak?.datavalue?.value;
    if (cat) out.set(id, cat);
  }
  return out;
}

export function parseWikidataImages(json: unknown): Map<string, PhotoHit> {
  const out = new Map<string, PhotoHit>();
  for (const [id, e] of Object.entries((json as ClaimsJson)?.entities ?? {})) {
    const file = e.claims?.P18?.[0]?.mainsnak?.datavalue?.value;
    if (!file || !/\.(jpe?g|png|webp|tiff?)$/i.test(file) || isLikelyNotAPhoto(file)) continue;
    out.set(id, { url: filePathUrl(file), page: `${COMMONS}File:${encodeURIComponent(file.replace(/ /g, '_'))}`, credit: 'Image via Wikimedia Commons' });
  }
  return out;
}

/** Mapillary street-level pictures around a point (needs a free client token). */
export function mapillaryUrl(lat: number, lng: number, token: string, meters = 25): string {
  const d = meters / 111_320;
  const dl = meters / (111_320 * Math.cos((lat * Math.PI) / 180));
  const bbox = [lng - dl, lat - d, lng + dl, lat + d].map((n) => n.toFixed(6)).join(',');
  return `https://graph.mapillary.com/images?${new URLSearchParams({ access_token: token, fields: 'id,thumb_1024_url,creator,captured_at', bbox, limit: '5' }).toString()}`;
}

interface MapillaryJson {
  data?: { id: string; thumb_1024_url?: string; creator?: { username?: string } }[];
}

/** The first street-level picture near the place. Labelled "near here": it may not show the place itself. */
export function parseMapillary(json: unknown): PhotoHit | undefined {
  const img = (json as MapillaryJson)?.data?.find((d) => d.thumb_1024_url);
  if (!img) return undefined;
  const who = img.creator?.username ? `${img.creator.username} · ` : '';
  return { url: img.thumb_1024_url!, page: `https://www.mapillary.com/app/?pKey=${img.id}`, credit: `Street view near here: ${who}Mapillary, CC BY-SA` };
}

// ---------- Galleries: several photos of one place, best views first ----------

/** Commons marks its best photos; those come first in a gallery. */
const QUALITY_CATS = ['Category:Featured pictures on Wikimedia Commons', 'Category:Quality images', 'Category:Valued images sorted by promotion date'];

/** Photos filed in a place's Commons category, with whether Commons rated them featured, quality or valued. */
export function commonsGalleryUrl(category: string): string {
  return api('commons.wikimedia.org', {
    action: 'query',
    generator: 'categorymembers',
    gcmtitle: `Category:${category}`,
    gcmtype: 'file',
    gcmlimit: '40',
    prop: 'imageinfo|categories',
    iiprop: 'url|size',
    iiurlwidth: '960',
    clcategories: QUALITY_CATS.join('|'),
    cllimit: 'max',
  });
}

interface GalleryJson {
  query?: { pages?: { title: string; imageinfo?: { thumburl?: string; descriptionurl?: string; width?: number; height?: number }[]; categories?: { title: string }[] }[] };
}

/**
 * Pure: the best photos in a category. Featured, then quality, then valued
 * pictures first; then wide, large photos (views of a place, rather than close-ups
 * of details); never logos, maps or drawings.
 */
export function parseCommonsGallery(json: unknown, max = 6): PhotoHit[] {
  const scored: { p: PhotoHit; score: number; title: string }[] = [];
  for (const pg of (json as GalleryJson)?.query?.pages ?? []) {
    const info = pg.imageinfo?.[0];
    if (!info?.thumburl || !/\.(jpe?g|png|webp)$/i.test(pg.title) || isLikelyNotAPhoto(pg.title)) continue;
    const cats = (pg.categories ?? []).map((c) => c.title);
    const rated = cats.includes(QUALITY_CATS[0]) ? 3 : cats.includes(QUALITY_CATS[1]) ? 2 : cats.includes(QUALITY_CATS[2]) ? 1 : 0;
    const w = info.width ?? 0, h = info.height ?? 0;
    const wide = w && h ? (w >= h ? 0.5 : 0) : 0;
    const big = w * h >= 2_000_000 ? 0.3 : 0;
    // Interiors, details and old scans are less useful to judge a place from outside.
    const detail = /interior|inside|detail|ceiling|altar|organ|plaque|inscription|sign|ticket|menu|\b1[89]\d\d\b/i.test(pg.title) ? -0.6 : 0;
    scored.push({
      p: { url: info.thumburl, page: info.descriptionurl ?? `${COMMONS}${encodeURIComponent(pg.title.replace(/ /g, '_'))}`, credit: 'Image via Wikimedia Commons' },
      score: rated * 2 + wide + big + detail,
      title: pg.title,
    });
  }
  return scored
    .sort((x, y) => y.score - x.score || x.title.localeCompare(y.title))
    .slice(0, max)
    .map((x) => x.p);
}

/** Pure: same picture? (Commons thumbnails and FilePath links name the file differently.) */
export function samePhoto(a: string, b: string): boolean {
  const file = (u: string) => decodeURIComponent(u.split('?')[0]).replace(/^.*\/(?:\d+px-)?/, '').replace(/^.*FilePath\//, '').replace(/ /g, '_').toLowerCase();
  return file(a) === file(b);
}
