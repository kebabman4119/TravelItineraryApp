/**
 * Builds a self-contained HTML page that draws the itinerary with MapLibre GL
 * on a free, keyless basemap: OpenFreeMap (OpenStreetMap data) by default.
 * openstreetmap.org's own tile servers are not used, because they block apps
 * (their usage policy needs a Referer, which a sandboxed page can't send). Pure: the same string is shown
 * in an <iframe> on web and in react-native-webview on phones.
 *
 * Drawn layers:
 *  - every neighborhood, filled by caution color (stronger if the route passes through it)
 *  - the route: walking legs solid, transit/taxi legs dashed, detour waypoints included
 *  - numbered stop markers, a start marker and (with a deadline) a return marker
 */
import type { Attraction, CautionLevel, Itinerary, LatLng, NeighborhoodFeature } from './types';

export const MAPLIBRE_VERSION = '5.24.1';
export const MAPLIBRE_JS = `https://unpkg.com/maplibre-gl@${MAPLIBRE_VERSION}/dist/maplibre-gl.js`;
export const MAPLIBRE_CSS = `https://unpkg.com/maplibre-gl@${MAPLIBRE_VERSION}/dist/maplibre-gl.css`;

export const CAUTION_COLORS: Record<CautionLevel, string> = {
  low: '#1E9E5A',
  elevated: '#E0A100',
  high: '#D64545',
};

export interface MapPoint {
  label: string;
  name: string;
  time?: string;
  location: LatLng;
  kind: 'start' | 'stop' | 'return';
}

export interface MapData {
  points: MapPoint[];
  /** One entry per leg: its path (with detour points) and mode. */
  legs: { path: LatLng[]; mode: 'walk' | 'transit' | 'taxi' }[];
  neighborhoods: {
    type: 'FeatureCollection';
    features: {
      type: 'Feature';
      geometry: NeighborhoodFeature['geometry'];
      properties: {
        name: string;
        character: string;
        description: string;
        highlights: string;
        caution: CautionLevel;
        color: string;
        onRoute: boolean;
        reason: string;
        status: string;
      };
    }[];
  };
}

/** Pure: turns an itinerary into the data the map page draws. */
export function itineraryMapData(
  plan: Itinerary,
  byId: Map<string, Attraction>,
  neighborhoods: NeighborhoodFeature[],
): MapData {
  const s = plan.settings;
  const points: MapPoint[] = [{ label: 'S', name: s.startPointName, time: s.startTime, location: s.startPoint, kind: 'start' }];
  const legs: MapData['legs'] = [];
  let prev = s.startPoint;
  const onRoute = new Set<string>();

  plan.stops.forEach((st, i) => {
    const a = byId.get(st.attractionId);
    if (!a) return;
    legs.push({ path: [prev, ...(st.legIn.waypoints ?? []), a.location], mode: st.legIn.mode });
    st.legIn.viaNeighborhoodIds?.forEach((id) => onRoute.add(id));
    if (a.neighborhoodId) onRoute.add(a.neighborhoodId);
    points.push({ label: String(i + 1), name: a.name, time: st.start, location: a.location, kind: 'stop' });
    prev = a.location;
  });
  if (plan.returnLeg && s.deadline) {
    legs.push({ path: [prev, ...(plan.returnLeg.waypoints ?? []), s.deadline.returnPoint], mode: plan.returnLeg.mode });
    plan.returnLeg.viaNeighborhoodIds?.forEach((id) => onRoute.add(id));
    points.push({ label: '⚑', name: s.deadline.returnPointName, time: plan.endsAt, location: s.deadline.returnPoint, kind: 'return' });
  }

  return {
    points,
    legs,
    neighborhoods: {
      type: 'FeatureCollection',
      features: neighborhoods.map((f) => ({
        type: 'Feature',
        geometry: f.geometry,
        properties: {
          name: f.properties.name,
          character: f.properties.character,
          description: f.properties.description ?? '',
          // Seed attractions inside the area, as "things to see".
          highlights: [...byId.values()]
            .filter((a) => a.neighborhoodId === f.properties.id)
            .slice(0, 5)
            .map((a) => a.name)
            .join(' · '),
          caution: f.properties.cautionLevel,
          color: CAUTION_COLORS[f.properties.cautionLevel],
          onRoute: onRoute.has(f.properties.id),
          reason: f.properties.cautionReason,
          status: f.properties.visitorStatus,
        },
      })),
    },
  };
}

/** JSON that is safe to drop inside a <script> tag. */
function safeJson(v: unknown): string {
  return JSON.stringify(v).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}

export interface MapSource {
  /** A MapLibre style URL (vector basemap). Preferred. */
  styleUrl?: string;
  /** Fallback raster tile template, used only when no styleUrl is given. */
  tileUrl?: string;
}

export function buildMapHtml(data: MapData, source: MapSource | string): string {
  const src: MapSource = typeof source === 'string' ? { tileUrl: source } : source;
  return `<!DOCTYPE html>
<html><head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
<link rel="stylesheet" href="${MAPLIBRE_CSS}" />
<style>
  html, body, #map { margin: 0; padding: 0; height: 100%; width: 100%; font-family: -apple-system, system-ui, Segoe UI, Roboto, sans-serif; }
  .pin { width: 26px; height: 26px; border-radius: 13px; background: #0B6E4F; color: #fff; font: 700 13px/26px system-ui, sans-serif;
         text-align: center; border: 2px solid #fff; box-shadow: 0 1px 4px rgba(0,0,0,.4); cursor: pointer; }
  .pin.start { background: #16202A; }
  .pin.return { background: #7E57C2; }
  .legend { position: absolute; left: 8px; top: 8px; background: rgba(255,255,255,.92); border-radius: 8px; padding: 6px 8px;
            font-size: 11px; color: #16202A; box-shadow: 0 1px 4px rgba(0,0,0,.2); }
  .legend span { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin: 0 4px 0 8px; vertical-align: -1px; }
  .legend span:first-child { margin-left: 0; }
  .area-label { font: 600 11px system-ui, sans-serif; color: #16202A; background: rgba(255,255,255,.8); padding: 1px 5px;
                border-radius: 4px; white-space: nowrap; pointer-events: none; border-left: 3px solid; }
  .info { display: none; position: absolute; left: 8px; right: 8px; bottom: 8px; max-height: 62%; overflow-y: auto;
          background: #fff; border-radius: 10px; padding: 10px 12px; box-shadow: 0 2px 10px rgba(0,0,0,.25); z-index: 5; }
  .info-x { position: absolute; top: 4px; right: 6px; border: 0; background: none; font-size: 20px; line-height: 20px; color: #5E6B78; cursor: pointer; }
  .area-pop { font-size: 12px; line-height: 1.35; color: #16202A; }
  .ap-name { font-weight: 800; font-size: 14px; padding-right: 14px; }
  .ap-char { color: #0B6E4F; font-weight: 600; margin: 2px 0 6px; }
  .ap-desc { margin-bottom: 6px; }
  .ap-hl { color: #5E6B78; margin-bottom: 6px; }
  .ap-caution { border-left: 3px solid; padding-left: 6px; margin-bottom: 4px; }
  .ap-note { color: #8A96A3; font-size: 10px; }
  .err { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; text-align: center;
         padding: 16px; color: #5E6B78; font-size: 13px; background: #F3F5F7; }
</style>
</head><body>
<div id="map"></div>
<div id="info" class="info" role="dialog"></div>
<div class="legend" title="Tap a shaded area to learn about it"><span style="background:${CAUTION_COLORS.low}"></span>Low <span style="background:${CAUTION_COLORS.elevated}"></span>Elevated <span style="background:${CAUTION_COLORS.high}"></span>High caution &nbsp;— walk &nbsp;┅ transit/taxi</div>
<script src="${MAPLIBRE_JS}"></script>
<script>
(function () {
  var DATA = ${safeJson(data)};
  var STYLE_URL = ${safeJson(src.styleUrl ?? '')};
  var TILES = ${safeJson(src.tileUrl ?? '')};
  if (!window.maplibregl) {
    document.body.insertAdjacentHTML('beforeend', '<div class="err">The map needs an internet connection to load. Your timeline below still works.</div>');
    return;
  }
  var map = new maplibregl.Map({
    container: 'map',
    style: STYLE_URL || {
      version: 8,
      sources: { osm: { type: 'raster', tiles: [TILES], tileSize: 256, maxzoom: 19,
        attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a> contributors' } },
      layers: [{ id: 'osm', type: 'raster', source: 'osm' }]
    },
    attributionControl: { compact: true }
  });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

  var bounds = new maplibregl.LngLatBounds();
  DATA.points.forEach(function (p) { bounds.extend([p.location.lng, p.location.lat]); });
  DATA.legs.forEach(function (l) { l.path.forEach(function (q) { bounds.extend([q.lng, q.lat]); }); });
  // Also fit the neighborhoods the route passes through, so their shading and labels are visible.
  DATA.neighborhoods.features.forEach(function (f) {
    if (!f.properties.onRoute) return;
    var polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    polys.forEach(function (poly) { poly[0].forEach(function (c) { bounds.extend(c); }); });
  });
  function fit() { if (!bounds.isEmpty()) map.fitBounds(bounds, { padding: 40, maxZoom: 16, duration: 0 }); }
  fit();
  // The frame can be measured before the app finishes laying it out, leaving
  // part of the box blank. Re-measure (and re-fit) when its size settles.
  var fitted = false;
  function remeasure() { map.resize(); if (!fitted) fit(); }
  if (window.ResizeObserver) new ResizeObserver(remeasure).observe(document.getElementById('map'));
  window.addEventListener('resize', remeasure);
  map.once('idle', function () { remeasure(); fitted = true; });
  setTimeout(remeasure, 300);
  setTimeout(function () { remeasure(); fitted = true; }, 1000);

  map.on('load', function () {
    map.addSource('areas', { type: 'geojson', data: DATA.neighborhoods });
    map.addLayer({ id: 'areas-fill', type: 'fill', source: 'areas', paint: {
      'fill-color': ['get', 'color'],
      'fill-opacity': ['case', ['get', 'onRoute'], 0.22, 0.07] } });
    map.addLayer({ id: 'areas-line', type: 'line', source: 'areas', paint: {
      'line-color': ['get', 'color'],
      'line-width': ['case', ['get', 'onRoute'], 2, 1],
      'line-opacity': ['case', ['get', 'onRoute'], 0.9, 0.4] } });

    var walk = DATA.legs.filter(function (l) { return l.mode === 'walk'; });
    var ride = DATA.legs.filter(function (l) { return l.mode !== 'walk'; });
    function lines(ls) {
      return { type: 'FeatureCollection', features: ls.map(function (l) {
        return { type: 'Feature', properties: {}, geometry: { type: 'LineString',
          coordinates: l.path.map(function (q) { return [q.lng, q.lat]; }) } };
      }) };
    }
    map.addSource('walk', { type: 'geojson', data: lines(walk) });
    map.addSource('ride', { type: 'geojson', data: lines(ride) });
    map.addLayer({ id: 'walk-casing', type: 'line', source: 'walk', layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#ffffff', 'line-width': 7 } });
    map.addLayer({ id: 'walk', type: 'line', source: 'walk', layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#1565C0', 'line-width': 4 } });
    map.addLayer({ id: 'ride', type: 'line', source: 'ride', layout: { 'line-cap': 'round' },
      paint: { 'line-color': '#1565C0', 'line-width': 3, 'line-dasharray': [2, 2] } });

    map.on('click', 'areas-fill', function (e) {
      var f = e.features && e.features[0];
      if (!f) return;
      var p = f.properties;
      var label = { low: 'Low caution', elevated: 'Elevated caution', high: 'High caution' }[p.caution];
      var el = document.createElement('div');
      el.className = 'area-pop';
      function add(tag, cls, text) { if (!text) return; var n = document.createElement(tag); if (cls) n.className = cls; n.textContent = text; el.appendChild(n); }
      add('div', 'ap-name', p.name);
      add('div', 'ap-char', p.character);
      add('div', 'ap-desc', p.description);
      if (p.highlights) add('div', 'ap-hl', 'See here: ' + p.highlights);
      var c = document.createElement('div'); c.className = 'ap-caution'; c.style.borderLeftColor = p.color;
      c.textContent = label + (p.status === 'avoid-after-dark' ? ' · avoid after dark' : p.status === 'avoid' ? ' · flagged to avoid' : '') + ': ' + p.reason;
      el.appendChild(c);
      add('div', 'ap-note', 'Sample data to verify. Conditions change; use your own judgment.');
      var panel = document.getElementById('info');
      panel.innerHTML = '';
      var x = document.createElement('button'); x.className = 'info-x'; x.textContent = '×'; x.setAttribute('aria-label', 'Close');
      x.onclick = function () { panel.style.display = 'none'; };
      panel.appendChild(x);
      panel.appendChild(el);
      panel.style.display = 'block';
      panel.scrollTop = 0;
    });
  });

  // Name labels for the neighborhoods the route passes through.
  DATA.neighborhoods.features.forEach(function (f) {
    if (!f.properties.onRoute) return;
    var ring = f.geometry.type === 'Polygon' ? f.geometry.coordinates[0] : f.geometry.coordinates[0][0];
    var lng = 0, lat = 0, n = ring.length - 1;
    for (var i = 0; i < n; i++) { lng += ring[i][0]; lat += ring[i][1]; }
    var el = document.createElement('div');
    el.className = 'area-label';
    el.style.borderLeftColor = f.properties.color;
    el.textContent = f.properties.name;
    new maplibregl.Marker({ element: el }).setLngLat([lng / n, lat / n]).addTo(map);
  });

  DATA.points.forEach(function (p) {
    var el = document.createElement('div');
    el.className = 'pin ' + p.kind;
    el.textContent = p.label;
    var pop = document.createElement('div');
    var b = document.createElement('b'); b.textContent = p.name; pop.appendChild(b);
    if (p.time) { var t = document.createElement('div'); t.textContent = p.time; pop.appendChild(t); }
    new maplibregl.Marker({ element: el }).setLngLat([p.location.lng, p.location.lat])
      .setPopup(new maplibregl.Popup({ offset: 16, closeButton: false }).setDOMContent(pop)).addTo(map);
  });
})();
</script>
</body></html>`;
}
