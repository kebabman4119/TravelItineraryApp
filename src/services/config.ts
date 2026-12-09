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
  /** Raster tile template used by the MapLibre WebView. Respect the OSM tile usage policy. */
  mapTileUrl: process.env.EXPO_PUBLIC_MAP_TILE_URL ?? 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
} as const;
