/**
 * Builds a self-contained HTML page that draws the itinerary with MapLibre GL
 * on a free, keyless basemap: OpenFreeMap (OpenStreetMap data) by default.
 * openstreetmap.org's own tile servers are not used, because they block apps
 * (their usage policy needs a Referer, which a sandboxed page can't send). Pure: the same string is shown
 * in an <iframe> on web and in react-native-webview on phones.
 *
 * Drawn layers:
 *  - every neighborhood, filled by caution color (stronger if the route passes through it)
 *  - the route, one color per way of getting there so the key reads at a glance: walking as terracotta dots
 *    (following streets when a street route is loaded), real transit rides as a thick teal line through their
 *    stops, taxis on a real road route as a solid plum line. Rough estimates (no real line or road route yet)
 *    keep their mode's color but are drawn thin and dashed.
 *  - numbered stop markers, a start marker, (with a deadline) a return marker, and for each real ride a
 *    small marker where to get on (vehicle icon) and where to get off
 *
 * Offline: if MapLibre or the basemap can't load (no signal), the page draws
 * the same route, stops and neighborhoods as a simple street-less map from the
 * saved data, so the map stays usable without a connection.
 *
 * Updates: the page exposes window.__setData(data) and also listens for
 * {type: 'map-data', data} messages, so the app can redraw the route after an
 * edit without reloading the page (no blank flash, zoom kept).
 */
import { endPointOf } from './endPoint';
import { modeWord, segmentHead, VEHICLE_INFO } from './transitRides';
import type { Attraction, CautionLevel, Itinerary, LatLng, NeighborhoodFeature, RideSegment, RouteLeg } from './types';

/** Color of real transit rides, on the map and the schedule. */
export const RIDE_COLOR = '#1F4E5F';
/** Taxi legs: plum, a hue apart from walk (terracotta), transit (teal), the caution colors and the dark start pin. */
export const TAXI_COLOR = '#6B3F7A';
/** Walking legs: the brand terracotta, drawn as dots. */
export const WALK_COLOR = '#B4462F';

/** A small sample of each line style for the map key, drawn the same way as on the map. */
function keySwatch(color: string, style: 'dots' | 'thick' | 'solid' | 'dashed'): string {
  const line =
    style === 'dots'
      ? `<line x1="3" y1="6" x2="27" y2="6" stroke="${color}" stroke-width="4" stroke-linecap="round" stroke-dasharray="0 7" />`
      : style === 'dashed'
        ? `<line x1="2" y1="6" x2="28" y2="6" stroke="${color}" stroke-width="2.5" stroke-dasharray="5 4" />`
        : `<line x1="3" y1="6" x2="27" y2="6" stroke="${color}" stroke-width="${style === 'thick' ? 5 : 4}" stroke-linecap="round" />`;
  return `<svg class="sw" width="30" height="12" viewBox="0 0 30 12" aria-hidden="true">${line}</svg>`;
}

/** The map key: how each way of getting around is drawn, then the area caution colors. */
function mapKeyHtml(): string {
  const item = (key: string, swatch: string, label: string) => `<span class="k" data-k="${key}">${swatch}${label}</span>`;
  const area = (c: string, label: string) => `<span class="c"><i style="background:${c}"></i>${label}</span>`;
  return `<div class="legend" id="legend">
<div class="row">${item('walk', keySwatch(WALK_COLOR, 'dots'), 'Walk')}${item('transit', keySwatch(RIDE_COLOR, 'thick'), 'Bus / train')}${item('taxi', keySwatch(TAXI_COLOR, 'solid'), 'Taxi')}${item('est', keySwatch('#6E6259', 'dashed'), 'Rough estimate')}</div>
<div class="row areas" title="Tap a shaded area to learn about it"><b>Area caution</b>${area(CAUTION_COLORS.low, 'Low')}${area(CAUTION_COLORS.elevated, 'Elevated')}${area(CAUTION_COLORS.high, 'High')}${area(CAUTION_COLORS.unknown, 'Unknown')}</div>
</div>`;
}

export const MAPLIBRE_VERSION = '5.24.1';
export const MAPLIBRE_JS = `https://unpkg.com/maplibre-gl@${MAPLIBRE_VERSION}/dist/maplibre-gl.js`;
export const MAPLIBRE_CSS = `https://unpkg.com/maplibre-gl@${MAPLIBRE_VERSION}/dist/maplibre-gl.css`;

export const CAUTION_COLORS: Record<CautionLevel, string> = {
  low: '#2F7D55',
  elevated: '#C98A12',
  high: '#B23A3A',
  unknown: '#8C8077',
};

export interface MapPoint {
  label: string;
  name: string;
  time?: string;
  location: LatLng;
  /** 'board' / 'alight': where to get on and off a real transit ride. 'option': a start place not chosen (yet). */
  kind: 'start' | 'stop' | 'return' | 'board' | 'alight' | 'option';
  /** Picker maps: the place's id, sent back to the app when its pin is tapped. */
  id?: string;
  /** Extra line shown when the pin is tapped, e.g. "Train station in Baixa · 1.2 km north of the center". */
  detail?: string;
  /** Show the name in a tag beside the pin. */
  tag?: boolean;
}

export interface MapData {
  points: MapPoint[];
  /** One entry per leg: its path (with detour points) and mode. */
  legs: {
    path: LatLng[];
    mode: 'walk' | 'transit' | 'taxi';
    /** A real line (drawn solid), not an estimate. */
    line?: boolean;
    /** A taxi on a real road route (drawn solid along the roads). */
    road?: boolean;
  }[];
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
        /** Sources were checked and name no concern for this area. */
        checked: boolean;
        color: string;
        onRoute: boolean;
        reason: string;
        status: string;
        /** Footer line: where the caution level comes from. */
        note: string;
      };
    }[];
  };
  /** Frame these points instead of the whole route (picker maps: the chosen place and the center). */
  focus?: LatLng[];
  /** Hide the route legend (picker maps have no route). */
  hideLegend?: boolean;
}

/** Pure: turns an itinerary into the data the map page draws. */
function areaNote(p: NeighborhoodFeature['properties'], sampleData: boolean): string {
  if (p.cautionLevel === 'unknown' && p.statusSources.length) {
    const s = p.statusSources[0];
    return `Checked: ${s.publisher}, ${s.title}. No warning names this area; that doesn't mean risk-free. Use your own judgment.`;
  }
  if (p.cautionLevel === 'unknown' || !p.statusSources.length) {
    return 'No safety source has been checked for this area. Conditions change; check local advice and use your own judgment.';
  }
  const s = p.statusSources[0];
  return `Source: ${s.publisher}, ${s.title}.${sampleData ? ' Sample data to verify.' : ''} Conditions change; use your own judgment.`;
}

export function itineraryMapData(
  plan: Itinerary,
  byId: Map<string, Attraction>,
  neighborhoods: NeighborhoodFeature[],
  sampleData = false,
): MapData {
  const s = plan.settings;
  const points: MapPoint[] = [{ label: 'S', name: s.startPointName, time: s.startTime, location: s.startPoint, kind: 'start' }];
  const legs: MapData['legs'] = [];
  let prev = s.startPoint;
  const onRoute = new Set<string>();

  // A real ride is drawn as walk, line, walk, with markers where to get on and off
  // (listed before the stops, so stop numbers draw on top of them).
  const ridePoints: MapPoint[] = [];
  const addLeg = (leg: RouteLeg, to: LatLng) => {
    const r = leg.ride;
    if (!r) {
      const road = leg.mode !== 'walk' && leg.provider === 'osrm' && !!leg.geometry;
      legs.push({ path: leg.geometry ?? [prev, ...(leg.waypoints ?? []), to], mode: road ? 'taxi' : leg.mode, ...(road ? { road: true } : {}) });
      return;
    }
    const segs: RideSegment[] = r.change ? [r, r.change.ride] : [r];
    const last = segs[segs.length - 1];
    const firstLine = r.change ? (r.linePath ?? [r.board, r.alight]) : (r.linePath ?? r.path.slice(1, -1));
    legs.push({ path: [r.path[0], r.board], mode: 'walk' });
    legs.push({ path: firstLine, mode: 'transit', line: true });
    if (r.change) {
      const c = r.change.ride;
      legs.push({ path: [r.alight, c.board], mode: 'walk' });
      legs.push({ path: c.linePath ?? [c.board, c.alight], mode: 'transit', line: true });
    }
    legs.push({ path: [last.alight, r.path[r.path.length - 1]], mode: 'walk' });
    const stops = (seg: RideSegment) => `${seg.stopCount} stop${seg.stopCount > 1 ? 's' : ''}`;
    const towards = (seg: RideSegment) => (seg.towards ? ` towards ${seg.towards}` : '');
    segs.forEach((seg, k) => {
      const icon = VEHICLE_INFO[seg.vehicle].icon;
      ridePoints.push({ label: icon, name: `Get on at ${seg.boardName}: ${segmentHead(seg)}${towards(seg)}`, location: seg.board, kind: 'board' });
      const changeHere = k < segs.length - 1;
      ridePoints.push({
        label: changeHere ? '⇄' : '⤓',
        name: changeHere
          ? `Get off the ${modeWord(seg).toLowerCase()} at ${seg.alightName} (${stops(seg)}) and change to the ${segmentHead(segs[k + 1])}`
          : `Get off the ${modeWord(seg).toLowerCase()} at ${seg.alightName} (${stops(seg)})`,
        location: seg.alight,
        kind: 'alight',
      });
    });
  };

  plan.stops.forEach((st, i) => {
    const a = byId.get(st.attractionId);
    if (!a) return;
    addLeg(st.legIn, a.location);
    st.legIn.viaNeighborhoodIds?.forEach((id) => onRoute.add(id));
    if (a.neighborhoodId) onRoute.add(a.neighborhoodId);
    points.push({ label: String(i + 1), name: a.name, time: st.start, location: a.location, kind: 'stop' });
    prev = a.location;
  });
  const end = endPointOf(s);
  if (plan.returnLeg && end) {
    addLeg(plan.returnLeg, end.location);
    plan.returnLeg.viaNeighborhoodIds?.forEach((id) => onRoute.add(id));
    // Back at the start: the S marker already sits there, so no second marker on top of it.
    if (end.kind === 'deadline') points.push({ label: '⚑', name: end.name, time: plan.endsAt, location: end.location, kind: 'return' });
  }

  return {
    points: [points[0], ...ridePoints, ...points.slice(1)],
    legs,
    neighborhoods: neighborhoodLayer(neighborhoods, onRoute, sampleData, (id) =>
      // Seed attractions inside the area, as "things to see".
      [...byId.values()]
        .filter((a) => a.neighborhoodId === id)
        .slice(0, 5)
        .map((a) => a.name)
        .join(' · '),
    ),
  };
}

/** The neighborhoods as the map page draws them; areas in `onRoute` are drawn stronger and labelled. */
export function neighborhoodLayer(
  neighborhoods: NeighborhoodFeature[],
  onRoute: Set<string>,
  sampleData = false,
  highlights: (id: string) => string = () => '',
): MapData['neighborhoods'] {
  return {
    type: 'FeatureCollection',
    features: neighborhoods.map((f) => ({
      type: 'Feature',
      geometry: f.geometry,
      properties: {
        name: f.properties.name,
        character: f.properties.character,
        description: f.properties.description ?? '',
        highlights: highlights(f.properties.id),
        caution: f.properties.cautionLevel,
        checked: f.properties.cautionLevel === 'unknown' && f.properties.statusSources.length > 0,
        color: CAUTION_COLORS[f.properties.cautionLevel],
        onRoute: onRoute.has(f.properties.id),
        reason: f.properties.cautionReason,
        status: f.properties.visitorStatus,
        note: areaNote(f.properties, sampleData),
      },
    })),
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

export const MAP_MESSAGE_TYPE = 'map-data';
/** Posted by the map page to the app once it has drawn something (basemap or offline drawing). */
export const MAP_READY_TYPE = 'map-ready';
/** Posted by a picker map when a place pin is tapped: {type, id}. */
export const MAP_PICK_TYPE = 'map-pick';

export function buildMapHtml(data: MapData, source: MapSource | string): string {
  const src: MapSource = typeof source === 'string' ? { tileUrl: source } : source;
  return `<!DOCTYPE html>
<html><head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
<link rel="stylesheet" href="${MAPLIBRE_CSS}" media="print" onload="this.media='all'" />
<style>
  html, body, #map, #offline { margin: 0; padding: 0; height: 100%; width: 100%; font-family: -apple-system, system-ui, Segoe UI, Roboto, sans-serif; }
  #offline { display: none; position: absolute; inset: 0; background: #F1E9DC; }
  #offline svg { width: 100%; height: 100%; display: block; }
  .off-note { position: absolute; left: 8px; right: 8px; bottom: 8px; background: rgba(35,28,23,.85); color: #fff; font-size: 11px;
              border-radius: 8px; padding: 5px 8px; pointer-events: none; }
  .pin { width: 26px; height: 26px; border-radius: 13px; background: #B4462F; color: #fff; font: 700 13px/26px system-ui, sans-serif;
         text-align: center; border: 2px solid #fff; box-shadow: 0 1px 4px rgba(0,0,0,.4); cursor: pointer; }
  .pin.start { background: #231C17; }
  .pin.return { background: #1F4E5F; }
  .pin.option { width: 24px; height: 24px; border-radius: 12px; background: #fff; color: #231C17; border: 2px solid #231C17;
    font: 13px/22px system-ui, sans-serif; opacity: .9; }
  .pin.start.picked { width: 34px; height: 34px; border-radius: 17px; font: 16px/34px system-ui, sans-serif; border-width: 3px; }
  .pin-tag { font: 700 12px system-ui, sans-serif; color: #fff; background: #231C17; padding: 3px 8px; border-radius: 10px;
    white-space: nowrap; box-shadow: 0 1px 4px rgba(0,0,0,.35); pointer-events: none; }
  .pin.board, .pin.alight { width: 22px; height: 22px; border-radius: 11px; background: #fff; color: ${RIDE_COLOR};
    border: 2px solid ${RIDE_COLOR}; font: 700 12px/20px system-ui, sans-serif; }
  .legend { position: absolute; left: 8px; top: 8px; box-sizing: border-box; max-width: calc(100% - 62px); background: rgba(255,255,255,.94); border-radius: 8px;
            padding: 6px 9px; font-size: 12px; line-height: 18px; color: #231C17; box-shadow: 0 1px 4px rgba(0,0,0,.2); z-index: 3; }
  .legend .row { display: flex; flex-wrap: wrap; align-items: center; column-gap: 12px; }
  .legend .k { display: inline-flex; align-items: center; gap: 5px; font-weight: 600; white-space: nowrap; }
  .legend .k.off { display: none; }
  .legend .sw { flex: none; }
  .legend .areas { column-gap: 10px; margin-top: 3px; padding-top: 3px; border-top: 1px solid #E7DDD0; font-size: 11px; color: #6E6259; }
  .legend .areas b { color: #231C17; font-weight: 600; margin-right: 8px; }
  .legend .areas b { margin-right: 0; }
  .legend .areas .c { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
  .legend .areas i { display: inline-block; width: 10px; height: 10px; border-radius: 2px; }
  .area-label { font: 600 11px system-ui, sans-serif; color: #231C17; background: rgba(255,255,255,.8); padding: 1px 5px;
                border-radius: 4px; white-space: nowrap; pointer-events: none; border-left: 3px solid; }
  .info { display: none; position: absolute; left: 8px; right: 8px; bottom: 8px; max-height: 62%; overflow-y: auto;
          background: #FFFDF9; border-radius: 14px; padding: 10px 12px; box-shadow: 0 2px 10px rgba(0,0,0,.25); z-index: 5; }
  .info-x { position: absolute; top: 4px; right: 6px; border: 0; background: none; font-size: 20px; line-height: 20px; color: #6E6259; cursor: pointer; }
  .area-pop { font-size: 12px; line-height: 1.35; color: #231C17; }
  .ap-name { font-weight: 800; font-size: 14px; padding-right: 14px; }
  .ap-char { color: #1F4E5F; font-weight: 600; margin: 2px 0 6px; }
  .ap-desc { margin-bottom: 6px; }
  .ap-hl { color: #6E6259; margin-bottom: 6px; }
  .ap-caution { border-left: 3px solid; padding-left: 6px; margin-bottom: 4px; }
  .ap-note { color: #6E6259; font-size: 12px; }
</style>
</head><body>
<div id="map"></div>
<div id="offline"></div>
<div id="info" class="info" role="dialog"></div>
${mapKeyHtml()}
<script src="${MAPLIBRE_JS}"></script>
<script>
(function () {
  var DATA = ${safeJson(data)};
  var STYLE_URL = ${safeJson(src.styleUrl ?? '')};
  var TILES = ${safeJson(src.tileUrl ?? '')};
  var MSG = ${safeJson(MAP_MESSAGE_TYPE)};
  var READY = ${safeJson(MAP_READY_TYPE)};
  var RIDE = ${safeJson(RIDE_COLOR)};
  var TAXI = ${safeJson(TAXI_COLOR)};
  var PICK = ${safeJson(MAP_PICK_TYPE)};
  function send(obj) {
    var m = JSON.stringify(obj);
    try {
      if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(m);
      else if (window.parent && window.parent !== window) window.parent.postMessage(m, '*');
    } catch (_) {}
  }
  /** Picker maps: a tapped place pin chooses that place in the app. */
  function tapPoint(p) {
    if (p.id) send({ type: PICK, id: p.id });
    showStop(p);
  }
  function legend(d) { document.getElementById('legend').style.display = d.hideLegend ? 'none' : ''; }
  var WALK = ${safeJson(WALK_COLOR)};
  /** Color of a leg by how it gets there (estimates keep their mode's color). */
  function legColor(l) { return l.mode === 'walk' ? WALK : l.mode === 'taxi' ? TAXI : RIDE; }
  function isEstimate(l) { return l.mode !== 'walk' && !l.line && !l.road; }
  /** Show only the key entries this day's route uses. */
  function updateKey(d) {
    var has = { walk: false, transit: false, taxi: false, est: false };
    d.legs.forEach(function (l) {
      if (isEstimate(l)) has.est = true;
      else has[l.mode === 'walk' ? 'walk' : l.line ? 'transit' : 'taxi'] = true;
    });
    if (!has.walk && !has.transit && !has.taxi && !has.est) has.walk = true;
    var ks = document.querySelectorAll('#legend .k');
    for (var i = 0; i < ks.length; i++) ks[i].className = has[ks[i].getAttribute('data-k')] ? 'k' : 'k off';
  }
  legend(DATA);
  updateKey(DATA);
  /** Top padding when framing the route: clear the key so it doesn't cover stops, if the map is tall enough. */
  function keyRoom(h, pad) {
    var k = document.getElementById('legend');
    var need = k ? k.offsetTop + k.offsetHeight + 24 : pad;
    return need > pad && need < h * 0.45 ? need : pad;
  }
  function signalReady() {
    var m = JSON.stringify({ type: READY });
    try {
      if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(m);
      else if (window.parent && window.parent !== window) window.parent.postMessage(m, '*');
    } catch (_) {}
  }
  var SVGNS = 'http://www.w3.org/2000/svg';
  var mode = 'loading'; // 'gl' once MapLibre is drawing, 'offline' for the saved-data drawing
  var map = null, glReady = false, markers = [];

  function rings(f) { return f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates; }
  function centroid(f) {
    var ring = rings(f)[0][0], lng = 0, lat = 0, n = ring.length - 1;
    for (var i = 0; i < n; i++) { lng += ring[i][0]; lat += ring[i][1]; }
    return [lng / n, lat / n];
  }
  /** [minLng, minLat, maxLng, maxLat] of the route, stops and the areas it passes through. */
  function boundsOf(d) {
    var b = [180, 90, -180, -90];
    function add(lng, lat) { b[0] = Math.min(b[0], lng); b[1] = Math.min(b[1], lat); b[2] = Math.max(b[2], lng); b[3] = Math.max(b[3], lat); }
    if (d.focus && d.focus.length) {
      d.focus.forEach(function (q) { add(q.lng, q.lat); });
      // One place alone: show the streets around it (about 600 m each way).
      if (b[2] - b[0] < 0.004 && b[3] - b[1] < 0.004) { b[0] -= 0.008; b[2] += 0.008; b[1] -= 0.005; b[3] += 0.005; }
      return b;
    }
    d.points.forEach(function (p) { add(p.location.lng, p.location.lat); });
    d.legs.forEach(function (l) { l.path.forEach(function (q) { add(q.lng, q.lat); }); });
    d.neighborhoods.features.forEach(function (f) {
      if (f.properties.onRoute) rings(f).forEach(function (poly) { poly[0].forEach(function (c) { add(c[0], c[1]); }); });
    });
    return b[0] > b[2] ? null : b;
  }

  function showInfo(p) {
    var label = p.checked ? 'No area warnings found' : { low: 'Low caution', elevated: 'Elevated caution', high: 'High caution', unknown: 'Caution unknown' }[p.caution];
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
    add('div', 'ap-note', p.note);
    var panel = document.getElementById('info');
    panel.innerHTML = '';
    var x = document.createElement('button'); x.className = 'info-x'; x.textContent = '×'; x.setAttribute('aria-label', 'Close');
    x.onclick = function () { panel.style.display = 'none'; };
    panel.appendChild(x);
    panel.appendChild(el);
    panel.style.display = 'block';
    panel.scrollTop = 0;
  }
  function showStop(p) {
    showInfo({ name: p.name, character: p.time ? 'At ' + p.time : p.detail || '', caution: 'low', color: '#2F7D55', reason: '', status: '' });
    var c = document.querySelector('#info .ap-caution'); if (c) c.remove();
    var n = document.querySelector('#info .ap-note'); if (n) n.remove();
  }

  // ---- Offline drawing: no streets, just the saved route, stops and areas. ----
  function drawOffline(d) {
    var box = document.getElementById('offline');
    box.style.display = 'block';
    box.innerHTML = '';
    var W = box.clientWidth || 360, H = box.clientHeight || 380, pad = 36, top = keyRoom(H, pad);
    var b = boundsOf(d) || [0, 0, 1, 1];
    var k = Math.cos(((b[1] + b[3]) / 2) * Math.PI / 180);
    var dx = Math.max((b[2] - b[0]) * k, 1e-4), dy = Math.max(b[3] - b[1], 1e-4);
    var s = Math.min((W - 2 * pad) / dx, (H - pad - top) / dy);
    var ox = (W - dx * s) / 2, oy = top + (H - pad - top - dy * s) / 2;
    function X(lng) { return ox + (lng - b[0]) * k * s; }
    function Y(lat) { return oy + (b[3] - lat) * s; }
    var svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    function el(tag, attrs, parent) {
      var n = document.createElementNS(SVGNS, tag);
      for (var a in attrs) n.setAttribute(a, attrs[a]);
      (parent || svg).appendChild(n);
      return n;
    }
    d.neighborhoods.features.forEach(function (f) {
      var p = f.properties;
      rings(f).forEach(function (poly) {
        var pts = poly[0].map(function (c) { return X(c[0]).toFixed(1) + ',' + Y(c[1]).toFixed(1); }).join(' ');
        var g = el('polygon', { points: pts, fill: p.color, 'fill-opacity': p.onRoute ? 0.22 : 0.08, stroke: p.color,
          'stroke-width': p.onRoute ? 2 : 1, 'stroke-opacity': p.onRoute ? 0.9 : 0.4 });
        g.style.cursor = 'pointer';
        g.addEventListener('click', function () { showInfo(p); });
      });
    });
    d.legs.forEach(function (l) {
      var pts = l.path.map(function (q) { return X(q.lng).toFixed(1) + ',' + Y(q.lat).toFixed(1); }).join(' ');
      var est = isEstimate(l), walk = l.mode === 'walk';
      if (!est) el('polyline', { points: pts, fill: 'none', stroke: '#fff', 'stroke-width': l.line ? 9 : 7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
      el('polyline', { points: pts, fill: 'none', stroke: legColor(l), 'stroke-width': l.line ? 6 : est ? 2.5 : 4,
        'stroke-dasharray': walk ? '0 7' : est ? '7 6' : '', 'stroke-linecap': est ? 'butt' : 'round', 'stroke-linejoin': 'round' });
    });
    d.neighborhoods.features.forEach(function (f) {
      if (!f.properties.onRoute) return;
      var c = centroid(f);
      var t = el('text', { x: X(c[0]), y: Y(c[1]), 'text-anchor': 'middle', 'font-size': 11, 'font-weight': 600, fill: '#231C17',
        stroke: '#fff', 'stroke-width': 3, 'paint-order': 'stroke' });
      t.textContent = f.properties.name;
      t.style.pointerEvents = 'none';
    });
    d.points.forEach(function (p) {
      var g = el('g', {});
      g.style.cursor = 'pointer';
      var small = p.kind === 'board' || p.kind === 'alight';
      el('circle', { cx: X(p.location.lng), cy: Y(p.location.lat), r: small ? 10 : 13, stroke: small ? RIDE : '#fff', 'stroke-width': 2,
        fill: small || p.kind === 'option' ? '#fff' : p.kind === 'start' ? '#231C17' : p.kind === 'return' ? '#1F4E5F' : '#B4462F' }, g);
      if (p.kind === 'option') g.lastChild.setAttribute('stroke', '#231C17');
      var t = el('text', { x: X(p.location.lng), y: Y(p.location.lat) + 4.5, 'text-anchor': 'middle', 'font-size': small ? 11 : 13, 'font-weight': 700,
        fill: small ? RIDE : p.kind === 'option' ? '#231C17' : '#fff' }, g);
      t.textContent = p.label;
      if (p.tag) {
        var tg = el('text', { x: X(p.location.lng), y: Y(p.location.lat) - 19, 'text-anchor': 'middle', 'font-size': 12, 'font-weight': 700, fill: '#231C17',
          stroke: '#fff', 'stroke-width': 3, 'paint-order': 'stroke' }, g);
        tg.textContent = p.name;
      }
      g.addEventListener('click', function () { tapPoint(p); });
    });
    box.appendChild(svg);
    var note = document.createElement('div');
    note.className = 'off-note';
    note.textContent = 'Offline map: streets need a connection. Your route, stops and neighborhoods are drawn from saved data.';
    box.appendChild(note);
  }
  function goOffline() {
    if (mode === 'offline') return;
    mode = 'offline';
    document.getElementById('map').style.display = 'none';
    drawOffline(DATA);
    signalReady();
  }

  // ---- Updates from the app: redraw in place, no page reload. ----
  window.__setData = function (d) {
    var focusMoved = JSON.stringify(d.focus || null) !== JSON.stringify(DATA.focus || null);
    DATA = d;
    legend(d);
    updateKey(d);
    if (mode === 'offline') drawOffline(d);
    else if (glReady) glUpdate(d, true, focusMoved);
  };
  function onMessage(e) {
    var m = e.data;
    if (typeof m === 'string') { try { m = JSON.parse(m); } catch (_) { return; } }
    if (m && m.type === MSG) window.__setData(m.data);
  }
  window.addEventListener('message', onMessage);
  document.addEventListener('message', onMessage);
  window.addEventListener('resize', function () { if (mode === 'offline') drawOffline(DATA); });

  if (!window.maplibregl) { goOffline(); return; }
  try {
    map = new maplibregl.Map({
      container: 'map',
      style: STYLE_URL || {
        version: 8,
        sources: { osm: { type: 'raster', tiles: [TILES], tileSize: 256, maxzoom: 19,
          attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a> contributors' } },
        layers: [{ id: 'osm', type: 'raster', source: 'osm' }]
      },
      attributionControl: { compact: true },
      // One finger scrolls the plan; two fingers (or Ctrl + scroll) move the map.
      cooperativeGestures: true
    });
  } catch (e) { goOffline(); return; }
  mode = 'gl';
  // No signal for the basemap: fall back to the saved-data drawing. If the
  // basemap turns up later after all, switch back to it (see 'load' below).
  map.on('error', function () { if (!glReady && navigator.onLine === false) goOffline(); });
  setTimeout(function () { if (!glReady) goOffline(); }, 8000);
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

  function lngLatBounds(b) { return new maplibregl.LngLatBounds([b[0], b[1]], [b[2], b[3]]); }
  function fit(animate) {
    var b = boundsOf(DATA);
    // Picker maps leave room at the sides and top for the chosen place's name tag.
    var h = document.getElementById('map').clientHeight;
    var pad = DATA.focus ? { top: 64, bottom: 36, left: 80, right: 80 } : { top: keyRoom(h, 56), bottom: 56, left: 56, right: 56 };
    if (b) map.fitBounds(lngLatBounds(b), { padding: pad, maxZoom: 16, duration: animate ? 500 : 0 });
  }
  fit(false);
  // The frame can be measured before the app finishes laying it out, leaving
  // part of the box blank. Re-measure (and re-fit) when its size settles.
  // Re-fit whenever the frame's size settles, until the user moves the map themselves.
  var userMoved = false;
  map.on('movestart', function (e) { if (e.originalEvent) userMoved = true; });
  function remeasure() { map.resize(); if (!userMoved) fit(false); }
  if (window.ResizeObserver) new ResizeObserver(remeasure).observe(document.getElementById('map'));
  window.addEventListener('resize', remeasure);
  map.once('idle', remeasure);
  setTimeout(remeasure, 300);
  setTimeout(remeasure, 1000);

  function lines(ls, colored) {
    return { type: 'FeatureCollection', features: ls.map(function (l) {
      return { type: 'Feature', properties: colored ? { color: legColor(l) } : {}, geometry: { type: 'LineString',
        coordinates: l.path.map(function (q) { return [q.lng, q.lat]; }) } };
    }) };
  }
  function glUpdate(d, refit, focusMoved) {
    map.getSource('areas').setData(d.neighborhoods);
    map.getSource('walk').setData(lines(d.legs.filter(function (l) { return l.mode === 'walk'; })));
    map.getSource('ride').setData(lines(d.legs.filter(isEstimate), true));
    map.getSource('road').setData(lines(d.legs.filter(function (l) { return l.road; })));
    map.getSource('line').setData(lines(d.legs.filter(function (l) { return l.line; })));
    markers.forEach(function (m) { m.remove(); });
    markers = [];
    // Name labels for the neighborhoods the route passes through.
    d.neighborhoods.features.forEach(function (f) {
      if (!f.properties.onRoute) return;
      var el = document.createElement('div');
      el.className = 'area-label';
      el.style.borderLeftColor = f.properties.color;
      el.textContent = f.properties.name;
      markers.push(new maplibregl.Marker({ element: el }).setLngLat(centroid(f)).addTo(map));
    });
    d.points.forEach(function (p) {
      var el = document.createElement('div');
      el.className = 'pin ' + p.kind + (p.tag ? ' picked' : '');
      el.textContent = p.label;
      el.title = p.name;
      if (p.tag) {
        var tag = document.createElement('div');
        tag.className = 'pin-tag';
        tag.textContent = p.name;
        markers.push(new maplibregl.Marker({ element: tag, offset: [0, -32] }).setLngLat([p.location.lng, p.location.lat]).addTo(map));
      }
      // Keep the click on the stop: without stopPropagation the map also sees it and opens the
      // neighborhood underneath, whose panel then covers the stop.
      el.addEventListener('click', function (e) { e.stopPropagation(); tapPoint(p); });
      markers.push(new maplibregl.Marker({ element: el }).setLngLat([p.location.lng, p.location.lat]).addTo(map));
    });
    if (focusMoved) fit(true);
    else if (refit) {
      // Only move the view if the new route doesn't fit in it.
      var nb = boundsOf(d), view = map.getBounds();
      if (nb && !(view.contains([nb[0], nb[1]]) && view.contains([nb[2], nb[3]]))) fit(true);
    }
  }

  // Tint the base map toward the app's warm paper palette. Best effort: style layers differ between map styles.
  function warmBaseMap() {
    try {
      map.getStyle().layers.forEach(function (l) {
        var id = l.id.toLowerCase();
        if (l.type === 'background') map.setPaintProperty(l.id, 'background-color', '#F4EEE4');
        else if (l.type === 'fill' && id.indexOf('water') >= 0) map.setPaintProperty(l.id, 'fill-color', '#BFD7DA');
        else if (l.type === 'fill' && /park|wood|grass|forest|green/.test(id)) map.setPaintProperty(l.id, 'fill-color', '#DCE5CC');
        else if (l.type === 'fill' && /building/.test(id)) map.setPaintProperty(l.id, 'fill-color', '#E9DFD1');
      });
    } catch (e) {}
  }

  map.on('load', function () {
    if (mode === 'offline') {
      mode = 'gl';
      document.getElementById('offline').style.display = 'none';
      document.getElementById('map').style.display = 'block';
      map.resize();
      fit(false);
    }
    glReady = true;
    signalReady();
    warmBaseMap();
    var empty = { type: 'FeatureCollection', features: [] };
    map.addSource('areas', { type: 'geojson', data: empty });
    map.addLayer({ id: 'areas-fill', type: 'fill', source: 'areas', paint: {
      'fill-color': ['get', 'color'],
      'fill-opacity': ['case', ['get', 'onRoute'], 0.22, 0.07] } });
    map.addLayer({ id: 'areas-line', type: 'line', source: 'areas', paint: {
      'line-color': ['get', 'color'],
      'line-width': ['case', ['get', 'onRoute'], 2, 1],
      'line-opacity': ['case', ['get', 'onRoute'], 0.9, 0.4] } });
    map.addSource('walk', { type: 'geojson', data: empty });
    map.addSource('ride', { type: 'geojson', data: empty });
    // Walking: round dots on a soft white path, so it can't be mistaken for a ride.
    map.addLayer({ id: 'walk-casing', type: 'line', source: 'walk', layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#ffffff', 'line-width': 7, 'line-opacity': 0.8 } });
    map.addLayer({ id: 'walk', type: 'line', source: 'walk', layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': WALK, 'line-width': 4.5, 'line-dasharray': [0, 1.8] } });
    // Rough estimates: thin dashes in their mode's color (teal for transit, plum for taxi).
    map.addLayer({ id: 'ride', type: 'line', source: 'ride', layout: { 'line-cap': 'butt' },
      paint: { 'line-color': ['get', 'color'], 'line-width': 2.5, 'line-dasharray': [3, 2.5] } });
    map.addSource('road', { type: 'geojson', data: empty });
    map.addLayer({ id: 'road-casing', type: 'line', source: 'road', layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#ffffff', 'line-width': 7 } });
    map.addLayer({ id: 'road', type: 'line', source: 'road', layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': TAXI, 'line-width': 4 } });
    map.addSource('line', { type: 'geojson', data: empty });
    map.addLayer({ id: 'line-casing', type: 'line', source: 'line', layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#ffffff', 'line-width': 10 } });
    map.addLayer({ id: 'line', type: 'line', source: 'line', layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': RIDE, 'line-width': 6 } });
    map.on('click', 'areas-fill', function (e) {
      var f = e.features && e.features[0];
      if (f) showInfo(f.properties);
    });
    glUpdate(DATA, false);
  });
})();
</script>
</body></html>`;
}
