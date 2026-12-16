import type { Attraction, Destination, NeighborhoodCollection } from '../../core/types';
import { seedAttractionSource, seedDestinationCatalog, seedNeighborhoodSource } from './seedSource';
import type { AttractionSource, DestinationCatalog, NeighborhoodSource } from './types';
import { wikivoyageAttractionSource } from './wikivoyageSource';
import { liveAttractionSource, liveDestinationCatalog, liveNeighborhoodSource } from './live';

export * from './types';
import { withPhotos } from './photos';
export { seedDestinationCatalog } from './seedSource';
export { isFindingPhotos, subscribePhotoUpdates, waitForPhotos } from './photos';
export { PREBUILT } from '../prebuilt';
export {
  isEnriching,
  LIVE_DISCLAIMER,
  prepareLiveCity,
  savedLiveCities,
  searchCities,
  subscribeLiveUpdates,
  waitForEnrichment,
  type CityResult,
} from './live';

/**
 * The cities the app knows: the curated seed cities first, then any city the
 * user found with search (saved on the device). New cities are found with
 * `searchCities` and loaded with `prepareLiveCity`.
 */
export const destinationCatalog: DestinationCatalog = {
  async listDestinations() {
    return [...(await seedDestinationCatalog.listDestinations()), ...(await liveDestinationCatalog.listDestinations())];
  },
  async getDestination(id) {
    return (await seedDestinationCatalog.getDestination(id)) ?? (await liveDestinationCatalog.getDestination(id));
  },
};

/** Tried in order; the first source that supports a destination wins. */
const ATTRACTION_SOURCES: AttractionSource[] = [
  seedAttractionSource,
  liveAttractionSource,
  wikivoyageAttractionSource,
];
const NEIGHBORHOOD_SOURCES: NeighborhoodSource[] = [seedNeighborhoodSource, liveNeighborhoodSource];

export interface DestinationData {
  destination: Destination;
  attractions: Attraction[];
  neighborhoods: NeighborhoodCollection;
}

/** Load everything the app needs for one destination. */
export async function loadDestinationData(destinationId: string): Promise<DestinationData> {
  const destination = await destinationCatalog.getDestination(destinationId);
  if (!destination) throw new Error(`Unknown destination "${destinationId}"`);

  const attractionSource = ATTRACTION_SOURCES.find((s) => s.supports(destination));
  const neighborhoodSource = NEIGHBORHOOD_SOURCES.find((s) => s.supports(destination));
  if (!attractionSource || !neighborhoodSource) {
    throw new Error(`No data source supports "${destinationId}"`);
  }

  const [attractions, neighborhoods] = await Promise.all([
    attractionSource.getAttractions(destination),
    neighborhoodSource.getNeighborhoods(destination),
  ]);
  return { destination, attractions: await withPhotos(destination.id, attractions), neighborhoods };
}
