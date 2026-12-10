/**
 * Runtime configuration read from .env (see .env.example).
 * Expo inlines EXPO_PUBLIC_* variables at build time, so they end up inside the
 * app bundle: only put keys here that are safe to ship to a phone (free-tier,
 * domain/app-restricted). Never commit .env.
 */
export const config = {
  /** OpenRouteService key for walking routes. Empty = straight-line estimate fallback. */
  orsApiKey: process.env.EXPO_PUBLIC_ORS_API_KEY ?? '',
  /** Optional self-hosted or public OSRM server with a foot profile. */
  osrmBaseUrl: process.env.EXPO_PUBLIC_OSRM_BASE_URL ?? '',
  /** Open-Meteo needs no key. */
  openMeteoBaseUrl: process.env.EXPO_PUBLIC_OPEN_METEO_BASE_URL ?? 'https://api.open-meteo.com/v1',
  /**
   * Basemap style for the MapLibre map. OpenFreeMap is free, keyless and allows
   * app use (https://openfreemap.org). Set EXPO_PUBLIC_MAP_STYLE_URL="" to use
   * EXPO_PUBLIC_MAP_TILE_URL raster tiles instead.
   */
  mapStyleUrl: process.env.EXPO_PUBLIC_MAP_STYLE_URL ?? 'https://tiles.openfreemap.org/styles/liberty',
  /** Raster fallback. Don't point this at tile.openstreetmap.org: it blocks apps. */
  mapTileUrl: process.env.EXPO_PUBLIC_MAP_TILE_URL ?? '',
  /**
   * Live "any city" data, all keyless OpenStreetMap / Wikimedia services. Each
   * has a fair-use policy: the app searches only when you press Search, loads a
   * city once and then uses the copy saved on the device.
   */
  nominatimUrl: process.env.EXPO_PUBLIC_NOMINATIM_URL ?? 'https://nominatim.openstreetmap.org',
  overpassUrl: process.env.EXPO_PUBLIC_OVERPASS_URL ?? 'https://overpass-api.de/api/interpreter',
  /** Radius around the city center to look for attractions and neighborhoods. */
  liveRadiusMeters: Number(process.env.EXPO_PUBLIC_LIVE_RADIUS_METERS ?? 3500),
} as const;
