/**
 * Static registry of the bundled seed files.
 *
 * Metro (the React Native bundler) needs literal require/import paths, so every
 * destination is listed here explicitly. To add a destination, create
 * seed/<id>/attractions.json and seed/<id>/neighborhoods.geo.json, add an entry to
 * destinations.json, and add one line to SEED_FILES below.
 *
 * ALL OF THIS IS SAMPLE DATA TO VERIFY.
 */
import type { Attraction, Destination, NeighborhoodCollection } from '../../core/types';

import destinationsFile from './destinations.json';
import keyWestAttractions from './key-west/attractions.json';
import keyWestNeighborhoods from './key-west/neighborhoods.geo.json';
import lisbonAttractions from './lisbon/attractions.json';
import lisbonNeighborhoods from './lisbon/neighborhoods.geo.json';

export interface AttractionsFile {
  destinationId: string;
  sampleData: boolean;
  notice: string;
  attractions: Attraction[];
}

export interface DestinationsFile {
  sampleData: boolean;
  notice: string;
  destinations: Destination[];
}

export interface SeedBundle {
  attractions: AttractionsFile;
  neighborhoods: NeighborhoodCollection;
}

// JSON imports are typed loosely by TypeScript (strings instead of unions), so
// we cast here once and rely on validateSeed() + the unit tests for correctness.
export const SEED_DESTINATIONS = destinationsFile as unknown as DestinationsFile;

export const SEED_FILES: Record<string, SeedBundle> = {
  lisbon: {
    attractions: lisbonAttractions as unknown as AttractionsFile,
    neighborhoods: lisbonNeighborhoods as unknown as NeighborhoodCollection,
  },
  'key-west': {
    attractions: keyWestAttractions as unknown as AttractionsFile,
    neighborhoods: keyWestNeighborhoods as unknown as NeighborhoodCollection,
  },
};
