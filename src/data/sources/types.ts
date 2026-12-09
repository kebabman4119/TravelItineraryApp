import type { Attraction, Destination, NeighborhoodCollection } from '../../core/types';

/**
 * Where attractions come from. The MVP only has the seed source; live sources
 * (OpenStreetMap Overpass, Wikivoyage/Wikipedia) implement the same interface so
 * a new destination can be supported without hand-curating it.
 */
export interface AttractionSource {
  readonly id: string;
  /** True if this source can answer for the destination (seed: has a folder; live: any). */
  supports(destination: Destination): boolean;
  getAttractions(destination: Destination): Promise<Attraction[]>;
}

export interface NeighborhoodSource {
  readonly id: string;
  supports(destination: Destination): boolean;
  getNeighborhoods(destination: Destination): Promise<NeighborhoodCollection>;
}

export interface DestinationCatalog {
  listDestinations(): Promise<Destination[]>;
  getDestination(id: string): Promise<Destination | undefined>;
}

export class SourceNotImplementedError extends Error {
  constructor(sourceId: string) {
    super(`Data source "${sourceId}" is not implemented yet (planned after the MVP).`);
    this.name = 'SourceNotImplementedError';
  }
}
