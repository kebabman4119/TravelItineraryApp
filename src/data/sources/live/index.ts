/** Live "any city" sources: Nominatim search + Overpass/Wikipedia city data, saved on the device. */
import type { AttractionSource, DestinationCatalog, NeighborhoodSource } from '../types';
import { loadSavedCity, prepareLiveCity, queueMissingParts, savedLiveCities, startEnrichment } from './liveCity';
import { isChainName, isFoodOrDrink } from '../../../core/chains';
import { isLikelyNotAPhoto } from '../../../core/describe';
import type { Destination } from '../../../core/types';

export { searchCities, type CityResult } from './nominatim';
export {
  isEnriching,
  LIVE_DISCLAIMER,
  prepareLiveCity,
  savedLiveCities,
  subscribeLiveUpdates,
  waitForEnrichment,
  type LiveCityBundle,
} from './liveCity';

const isLive = (d: Destination) => d.origin === 'osm';

/** The saved bundle, re-fetched (from the stored search result) if it was evicted. */
async function bundleFor(id: string) {
  const entry = (await savedLiveCities()).find((e) => e.id === id);
  const saved = await loadSavedCity(id);
  if (saved) {
    // Cities saved before a newer background part existed (e.g. the safety check) get it queued here too:
    // reopening a city from "Your cities" doesn't go through prepareLiveCity.
    if (entry) await queueMissingParts(saved, entry.city);
    // A city whose restaurants or neighborhoods didn't finish loading picks them up now.
    if (saved.pending?.length && entry) startEnrichment(entry.city);
    return saved;
  }
  if (!entry) throw new Error(`City "${id}" isn't saved on this device. Search for it again.`);
  return prepareLiveCity(entry.city);
}

export const liveDestinationCatalog: DestinationCatalog = {
  async listDestinations() {
    const out: Destination[] = [];
    for (const e of await savedLiveCities()) {
      const b = await loadSavedCity(e.id);
      if (b) out.push(b.destination);
    }
    return out;
  },
  async getDestination(id) {
    if (!id.startsWith('osm-')) return undefined;
    return (await loadSavedCity(id))?.destination;
  },
};

export const liveAttractionSource: AttractionSource = {
  id: 'osm-live',
  supports: isLive,
  async getAttractions(d) {
    // Saved and shipped cities were loaded before the chain filter existed: apply the name list here too.
    // Older copies also kept Wikipedia lead images that are logos or maps: those aren't photos of the place.
    return (await bundleFor(d.id)).attractions
      .filter((a) => !(isFoodOrDrink(a.categories) && isChainName(a.name)))
      .map((a) => (a.photoUrl && a.photoCredit === 'Image via Wikipedia' && isLikelyNotAPhoto(a.photoUrl) ? { ...a, photoUrl: undefined, photoCredit: undefined, photoPage: undefined } : a));
  },
};

export const liveNeighborhoodSource: NeighborhoodSource = {
  id: 'osm-live',
  supports: isLive,
  async getNeighborhoods(d) {
    return (await bundleFor(d.id)).neighborhoods;
  },
};
