/**
 * PLANNED (post-MVP): live attractions from OpenStreetMap via the Overpass API.
 *
 * Sketch of the intended implementation:
 *  - Query tourism=attraction|museum|viewpoint|artwork, historic=*, leisure=park,
 *    amenity=marketplace|restaurant|cafe, natural=beach inside destination.bbox.
 *  - Map OSM tags to Category[] (e.g. tourism=museum -> 'museums', natural=beach -> 'beaches').
 *  - Parse opening_hours with an OSM opening_hours parser into OpeningHours.
 *  - Estimate visitMinutes and cost from the category when OSM has no data.
 *  - Set source = { kind: 'osm-overpass', ref: 'node/123', verified: false }.
 * Endpoint and rate limits: https://wiki.openstreetmap.org/wiki/Overpass_API
 */
import type { AttractionSource } from './types';
import { SourceNotImplementedError } from './types';

export const overpassAttractionSource: AttractionSource = {
  id: 'osm-overpass',
  supports: () => false,
  async getAttractions() {
    throw new SourceNotImplementedError('osm-overpass');
  },
};
