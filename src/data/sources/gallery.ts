/**
 * Extra free photos of one place for the card's photo pager: the best pictures
 * in its Wikimedia Commons category (featured and quality pictures first).
 * Loaded only for the card on screen, saved on the device, never blocking.
 */
import { commonsGalleryUrl, parseCommonsGallery, parseWikidataCategories, parseWikidataImages, wikidataImagesUrl, type PhotoHit } from '../../core/photos';
import type { Attraction } from '../../core/types';
import { fetchJson } from '../../services/http';
import { loadJson, saveJson } from '../../services/storage';

const key = (id: string) => `gallery:${id}`;
const RETRY_AFTER_DAYS = 30;
const running = new Map<string, Promise<PhotoHit[]>>();

interface Saved {
  at: string;
  photos: PhotoHit[];
}

/** Free photos for the gallery (the card's main photo not included). Never throws. */
export function freeGallery(a: Pick<Attraction, 'id' | 'commonsCategory' | 'wikidata'>): Promise<PhotoHit[]> {
  const known = running.get(a.id);
  if (known) return known;
  const job = (async () => {
    const saved = await loadJson<Saved>(key(a.id));
    if (saved && Date.now() - Date.parse(saved.at) < RETRY_AFTER_DAYS * 86_400_000) return saved.photos;
    let category = a.commonsCategory;
    const photos: PhotoHit[] = [];
    try {
      if (a.wikidata) {
        const json = await fetchJson(wikidataImagesUrl([a.wikidata]), {}, 12_000);
        const main = parseWikidataImages(json).get(a.wikidata);
        if (main) photos.push(main);
        category ??= parseWikidataCategories(json).get(a.wikidata);
      }
      if (category) photos.push(...parseCommonsGallery(await fetchJson(commonsGalleryUrl(category), {}, 12_000)));
    } catch {
      return photos; // offline: try again another time, nothing saved
    }
    await saveJson(key(a.id), { at: new Date().toISOString(), photos } satisfies Saved);
    return photos;
  })();
  running.set(a.id, job);
  void job.finally(() => running.delete(a.id));
  return job;
}

/** For tests. */
export function resetGallerySession() {
  running.clear();
}
