import type { Destination } from '../../core/types';
import { SEED_DESTINATIONS, SEED_FILES } from '../seed';
import type { AttractionSource, DestinationCatalog, NeighborhoodSource } from './types';

/** Reads the hand-curated JSON bundled with the app. Works offline. */
export const seedDestinationCatalog: DestinationCatalog = {
  async listDestinations() {
    return SEED_DESTINATIONS.destinations;
  },
  async getDestination(id) {
    return SEED_DESTINATIONS.destinations.find((d) => d.id === id);
  },
};

const hasSeed = (d: Destination) => d.id in SEED_FILES;

export const seedAttractionSource: AttractionSource = {
  id: 'seed',
  supports: hasSeed,
  async getAttractions(destination) {
    const bundle = SEED_FILES[destination.id];
    if (!bundle) throw new Error(`No seed attractions for "${destination.id}"`);
    return bundle.attractions.attractions;
  },
};

export const seedNeighborhoodSource: NeighborhoodSource = {
  id: 'seed',
  supports: hasSeed,
  async getNeighborhoods(destination) {
    const bundle = SEED_FILES[destination.id];
    if (!bundle) throw new Error(`No seed neighborhoods for "${destination.id}"`);
    return bundle.neighborhoods;
  },
};
