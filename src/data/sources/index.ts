import type { Attraction, Destination, NeighborhoodCollection } from '../../core/types';
import { overpassAttractionSource } from './overpassSource';
import { seedAttractionSource, seedDestinationCatalog, seedNeighborhoodSource } from './seedSource';
import type { AttractionSource, NeighborhoodSource } from './types';
import { wikivoyageAttractionSource } from './wikivoyageSource';

export * from './types';
export { seedDestinationCatalog } from './seedSource';

/** Tried in order; the first source that supports a destination wins. */
const ATTRACTION_SOURCES: AttractionSource[] = [
  seedAttractionSource,
  overpassAttractionSource,
  wikivoyageAttractionSource,
];
const NEIGHBORHOOD_SOURCES: NeighborhoodSource[] = [seedNeighborhoodSource];

export interface DestinationData {
  destination: Destination;
  attractions: Attraction[];
  neighborhoods: NeighborhoodCollection;
}

/** Load everything the app needs for one destination. */
export async function loadDestinationData(destinationId: string): Promise<DestinationData> {
  const destination = await seedDestinationCatalog.getDestination(destinationId);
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
  return { destination, attractions, neighborhoods };
}
