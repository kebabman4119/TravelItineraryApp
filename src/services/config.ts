/**
 * Runtime configuration read from .env (see .env.example).
 * Expo inlines EXPO_PUBLIC_* variables at build time, so they end up inside the
 * app bundle: only put keys here that are safe to ship to a phone (free-tier,
 * domain/app-restricted). Never commit .env.
 */
export const config = {
  /**
   * Walking routes that follow streets: an OSRM server with a foot profile.
   * The default is the free FOSSGIS server (https://routing.openstreetmap.de,
   * keyless, fair use). The URL is the server's foot-profile root; the app adds
   * /route/v1/driving/... (the profile word in the path is ignored by OSRM).
   * Set EXPO_PUBLIC_STREET_ROUTING=off to use straight-line estimates only.
   */
  osrmBaseUrl: process.env.EXPO_PUBLIC_OSRM_BASE_URL ?? 'https://routing.openstreetmap.de/routed-foot',
  /** Taxi legs (rides with no real transit line) follow roads: the same free server's car profile. */
  osrmCarBaseUrl: process.env.EXPO_PUBLIC_OSRM_CAR_BASE_URL ?? 'https://routing.openstreetmap.de/routed-car',
  streetRouting: process.env.EXPO_PUBLIC_STREET_ROUTING !== 'off',
  /** Look up real transit lines and stops in OpenStreetMap for transit legs. */
  transitRides: process.env.EXPO_PUBLIC_TRANSIT_RIDES !== 'off',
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
  /** Optional: your own Overpass server, asked before the public ones. */
  overpassUrl: process.env.EXPO_PUBLIC_OVERPASS_URL as string | undefined,
  /**
   * Optional: a free Mapillary client token (mapillary.com/dashboard/developers).
   * With it, places with no other photo get a street-level picture taken near
   * them, labelled "Street view near here". Empty = off.
   */
  mapillaryToken: process.env.EXPO_PUBLIC_MAPILLARY_TOKEN ?? '',
  /**
   * Where the web app is served for share links (e.g. https://wayside.example).
   * Empty = on the web, the address the app is open at right now; on phones,
   * share as text instead of a link.
   */
  shareBaseUrl: process.env.EXPO_PUBLIC_SHARE_BASE_URL ?? '',
  /**
   * Optional: the shared city cache (supabase/shared-cities.sql). The first person
   * to open a city loads it live; everyone after them gets the saved copy. Only
   * the project's *publishable* key belongs here, never a secret key. Empty = off.
   */
  supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
  supabaseKey: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '',
  /** Radius around the city center to look for attractions and neighborhoods. */
  liveRadiusMeters: Number(process.env.EXPO_PUBLIC_LIVE_RADIUS_METERS ?? 3500),
} as const;
