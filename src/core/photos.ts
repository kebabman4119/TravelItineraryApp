/**
 * Finding a real photo for a place without inventing anything: only Wikimedia
 * Commons files that OpenStreetMap points to, and Wikipedia articles whose title
 * matches the place's name and that sit right next to it. Pure helpers.
 */

export interface PhotoHit {
  url: string;
  /** Page with the photo's author and license. */
  page: string;
  credit: string;
}

const COMMONS = 'https://commons.wikimedia.org/wiki/';

/** Special:FilePath redirects to the image file at a given width. No API call needed. */
const filePathUrl = (file: string) => `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file.replace(/ /g, '_'))}?width=640`;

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
