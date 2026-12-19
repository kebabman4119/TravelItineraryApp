/** Geographic primitives shared by every module. Plain data, no UI or RN imports. */

export interface LatLng {
  lat: number;
  lng: number;
}

/** [minLng, minLat, maxLng, maxLat], the GeoJSON bbox order. */
export type BBox = [number, number, number, number];

/** A GeoJSON position is [lng, lat] (note the order). */
export type Position = [number, number];

export interface PolygonGeometry {
  type: 'Polygon';
  /** First ring is the outer boundary; first and last positions must be equal. */
  coordinates: Position[][];
}

export interface MultiPolygonGeometry {
  type: 'MultiPolygon';
  coordinates: Position[][][];
}

export type AreaGeometry = PolygonGeometry | MultiPolygonGeometry;
