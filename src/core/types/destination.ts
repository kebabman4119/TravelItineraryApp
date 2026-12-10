import type { BBox, LatLng } from './geo';

export type DestinationKind = 'historic-city' | 'beach-town' | 'port-stop' | 'other';

export type PresetPointKind =
  | 'airport'
  | 'cruise-terminal'
  | 'ferry-terminal'
  | 'train-station'
  | 'bus-station'
  | 'city-center'
  | 'landmark';

/** A named place a trip can start from or must return to (deadline return point). */
export interface PresetPoint {
  id: string;
  name: string;
  kind: PresetPointKind;
  location: LatLng;
  /** Rough door-to-door minutes from the city center by taxi/transit, if far away. */
  transferMinutesFromCenter?: number;
}

export interface Destination {
  /** URL-safe slug, also the seed folder name. */
  id: string;
  name: string;
  country: string;
  kind: DestinationKind;
  /** IANA zone, e.g. "Europe/Lisbon". Opening hours are in this zone. */
  timeZone: string;
  currency: string;
  center: LatLng;
  bbox: BBox;
  /** Initial map zoom (web-mercator). */
  defaultZoom: number;
  presetPoints: PresetPoint[];
  /** One-line blurb for the destination picker. */
  summary: string;
  sampleData: boolean;
  /** Where the destination came from: the bundled seed list, or a live OpenStreetMap search. */
  origin?: 'seed' | 'osm';
  /** For live cities: the OSM element of the place, e.g. "relation/5400890". */
  osmRef?: string;
}
