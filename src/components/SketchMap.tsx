/**
 * The day as a hand-drawn sketch: paper, a pen-dashed walking route, numbered
 * pins with the place names written beside them, and the neighborhoods you pass
 * through as soft washes. Drawn from saved data, so it works offline and looks
 * the same on every device. The street map (MapLibre) is one tap away.
 */
import { useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, G, Line, Path, Polygon, Rect, Text as SvgText } from 'react-native-svg';

import type { MapData } from '../core/mapHtml';
import { RIDE_COLOR } from '../core/mapHtml';
import { colors, fonts } from './theme';

type XY = [number, number];

/** Smooth a polyline into a gentle curve (midpoint quadratic), so routes look drawn by hand. */
export function smoothPath(pts: XY[]): string {
  if (!pts.length) return '';
  if (pts.length < 3) return `M${pts.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' L')}`;
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i][0] + pts[i + 1][0]) / 2;
    const my = (pts[i][1] + pts[i + 1][1]) / 2;
    d += ` Q${pts[i][0].toFixed(1)} ${pts[i][1].toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`;
  }
  const last = pts[pts.length - 1];
  return `${d} L${last[0].toFixed(1)} ${last[1].toFixed(1)}`;
}

/** A short name for a handwritten label: "São Jorge Castle", not "Castelo de São Jorge (Lisbon Castle)". */
export function shortLabel(name: string, max = 20): string {
  const n = name.replace(/\s*\(.*?\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
  if (n.length <= max) return n;
  const cut = n.slice(0, max);
  const sp = cut.lastIndexOf(' ');
  return `${(sp > 8 ? cut.slice(0, sp) : cut).trim()}…`;
}

export function SketchMap({ data, height = 300 }: { data: MapData; height?: number }) {
  const [width, setWidth] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setWidth(Math.round(e.nativeEvent.layout.width));

  const stops = data.points.filter((p) => p.kind === 'start' || p.kind === 'stop' || p.kind === 'return');
  const summary = `Sketch of your route: ${stops.map((p) => (p.kind === 'start' ? `start at ${p.name}` : p.kind === 'return' ? `back to ${p.name}` : `${p.label}. ${p.name}`)).join(', ')}.`;

  return (
    <View style={[styles.box, { height }]} onLayout={onLayout} accessible accessibilityRole="image" accessibilityLabel={summary}>
      {width > 0 ? <Drawing data={data} W={width} H={height} /> : null}
    </View>
  );
}

interface Pin {
  x: number;
  y: number;
  ink: string;
  mark: string;
  label: string;
  /** Drawn at the edge with an arrow because the real place is far off the sketch (an airport, say). */
  offMap: boolean;
}

/** Fit the stops; a start or end far outside them is pinned to the edge with an arrow instead of shrinking everything. */
export function sketchLayout(data: MapData, W: number, H: number) {
  const stops = data.points.filter((p) => p.kind === 'stop');
  const ends = data.points.filter((p) => p.kind === 'start' || p.kind === 'return');
  const core = stops.length ? stops : ends;
  if (!core.length) return undefined;
  let b = [
    Math.min(...core.map((p) => p.location.lng)),
    Math.min(...core.map((p) => p.location.lat)),
    Math.max(...core.map((p) => p.location.lng)),
    Math.max(...core.map((p) => p.location.lat)),
  ];
  // Never zoom in tighter than ~600 m across, so close stops don't sit on top of each other's labels.
  const minSpan = 0.006;
  const grow = (i: number, j: number) => {
    const span = b[j] - b[i];
    if (span < minSpan) {
      b[i] -= (minSpan - span) / 2;
      b[j] += (minSpan - span) / 2;
    }
  };
  grow(0, 2);
  grow(1, 3);
  // Ends close to the stops (within one more span of them) join the fit.
  const near = (p: (typeof ends)[number]) => {
    const sx = b[2] - b[0];
    const sy = b[3] - b[1];
    return p.location.lng > b[0] - sx && p.location.lng < b[2] + sx && p.location.lat > b[1] - sy && p.location.lat < b[3] + sy;
  };
  ends.filter(near).forEach((p) => {
    b = [Math.min(b[0], p.location.lng), Math.min(b[1], p.location.lat), Math.max(b[2], p.location.lng), Math.max(b[3], p.location.lat)];
  });
  const k = Math.cos((((b[1] + b[3]) / 2) * Math.PI) / 180);
  const padX = 70;
  const padY = 44;
  const dx = Math.max((b[2] - b[0]) * k, 1e-4);
  const dy = Math.max(b[3] - b[1], 1e-4);
  const s = Math.min((W - 2 * padX) / dx, (H - 2 * padY) / dy);
  const ox = (W - dx * s) / 2;
  const oy = (H - dy * s) / 2;
  const X = (lng: number) => ox + (lng - b[0]) * k * s;
  const Y = (lat: number) => oy + (b[3] - lat) * s;
  const edge = 22;
  const clampX = (x: number) => Math.min(W - edge, Math.max(edge, x));
  const clampY = (y: number) => Math.min(H - edge, Math.max(edge, y));

  const pins: Pin[] = [];
  data.points.forEach((p) => {
    if (p.kind !== 'start' && p.kind !== 'stop' && p.kind !== 'return') return;
    const x = X(p.location.lng);
    const y = Y(p.location.lat);
    const offMap = x < edge || x > W - edge || y < edge || y > H - edge;
    const ink = p.kind === 'start' ? colors.ink : p.kind === 'return' ? colors.accent : colors.primary;
    const label =
      p.kind === 'stop' ? shortLabel(p.name) : offMap ? `${p.kind === 'start' ? 'from' : 'back to'} ${shortLabel(p.name, 18)}` : p.kind === 'start' ? 'start' : 'end';
    pins.push({ x: clampX(x), y: clampY(y), ink, mark: p.kind === 'start' ? 'S' : p.kind === 'return' ? 'E' : p.label, label, offMap });
  });
  return { X, Y, pins };
}

function Drawing({ data, W, H }: { data: MapData; W: number; H: number }) {
  const layout = sketchLayout(data, W, H);
  if (!layout) return null;
  const { X, Y, pins } = layout;

  const rule = 26;
  const rules = Array.from({ length: Math.floor(H / rule) }, (_, i) => (i + 1) * rule);
  const areas = data.neighborhoods.features.filter((f) => f.properties.onRoute);
  const ringsOf = (f: (typeof areas)[number]) =>
    f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : (f.geometry.coordinates as number[][][][]);
  const rides = data.points.filter((p) => p.kind === 'board' || p.kind === 'alight');

  // Labels: try beside each pin (the roomier side first, then the other, then a line above or below) and take
  // the first spot that covers no pin and no other label, so every name stays next to its own number.
  type Box = { x0: number; x1: number; y0: number; y1: number };
  const hit = (a: Box, b: Box) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
  const pinBoxes: Box[] = pins.map((p) => ({ x0: p.x - 13, x1: p.x + 13, y0: p.y - 13, y1: p.y + 13 }));
  const used: Box[] = [];
  const labels = pins.map((p, i) => {
    const text = p.offMap ? `${p.label} ↗` : p.label;
    const w = text.length * 7.6;
    const roomRight = p.x < W * 0.55;
    const sides = roomRight ? (['start', 'end'] as const) : (['end', 'start'] as const);
    const tries: { anchor: 'start' | 'end'; dy: number }[] = [];
    for (const dy of [0, -20, 20, -38, 38]) for (const anchor of sides) tries.push({ anchor, dy });
    const boxFor = (t: (typeof tries)[number]): Box => {
      const x = t.anchor === 'start' ? p.x + 16 : p.x - 16;
      const y = p.y + 5 + t.dy;
      return { x0: t.anchor === 'start' ? x : x - w, x1: t.anchor === 'start' ? x + w : x, y0: y - 14, y1: y + 4 };
    };
    const fits = (b: Box) => b.x0 > 2 && b.x1 < W - 2 && b.y0 > 2 && b.y1 < H - 2 && !used.some((u) => hit(u, b)) && !pinBoxes.some((q, j) => j !== i && hit(q, b));
    const pick = tries.find((t) => fits(boxFor(t))) ?? tries[0];
    const box = boxFor(pick);
    used.push(box);
    return { x: pick.anchor === 'start' ? p.x + 16 : p.x - 16, y: p.y + 5 + pick.dy, anchor: pick.anchor, text };
  });

  // Neighborhood names go where they don't sit on a pin or a place name: the middle of the area, or a bit above or below.
  const taken: Box[] = [...used, ...pinBoxes];
  const free = (x: number, y: number, w: number) =>
    x - w / 2 > 6 && x + w / 2 < W - 6 && y > 18 && y < H - 8 && taken.every((t) => x + w / 2 < t.x0 || x - w / 2 > t.x1 || y < t.y0 || y - 16 > t.y1);
  const areaLabelAt = (cx: number, cy: number, text: string) => {
    const w = text.length * 7.5;
    for (const dy of [0, -34, 34, -68, 68]) if (free(cx, cy + dy, w)) return { x: cx, y: cy + dy };
    return undefined;
  };

  return (
    <Svg width={W} height={H}>
      <Rect x={0} y={0} width={W} height={H} fill="#F6EEDF" />
      {rules.map((y) => (
        <Line key={y} x1={0} x2={W} y1={y} y2={y} stroke={colors.accent} strokeOpacity={0.07} strokeWidth={1} />
      ))}
      {areas.map((f, i) => {
        const p = f.properties;
        const polys = ringsOf(f);
        let cx = 0;
        let cy = 0;
        let n = 0;
        polys.forEach((poly) =>
          poly[0].forEach((c) => {
            cx += c[0];
            cy += c[1];
            n++;
          }),
        );
        const text = shortLabel(p.name, 22);
        const at = n ? areaLabelAt(X(cx / n), Y(cy / n), text) : undefined;
        if (at) taken.push({ x0: at.x - text.length * 3.8, x1: at.x + text.length * 3.8, y0: at.y - 16, y1: at.y + 4 });
        return (
          <G key={i}>
            {polys.map((poly, j) => (
              <Polygon
                key={j}
                points={poly[0].map((c) => `${X(c[0]).toFixed(1)},${Y(c[1]).toFixed(1)}`).join(' ')}
                fill={p.color}
                fillOpacity={0.1}
                stroke={p.color}
                strokeOpacity={0.45}
                strokeWidth={1.5}
                strokeDasharray="2 5"
                strokeLinecap="round"
              />
            ))}
            {at ? (
              <SvgText x={at.x} y={at.y} fontFamily={fonts.hand} fontSize={17} fill={p.color} fillOpacity={0.8} textAnchor="middle">
                {text}
              </SvgText>
            ) : null}
          </G>
        );
      })}
      {data.legs.map((l, i) => {
        const d = smoothPath(l.path.map((q) => [X(q.lng), Y(q.lat)] as XY));
        if (l.line) return <Path key={i} d={d} fill="none" stroke={RIDE_COLOR} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" strokeOpacity={0.85} />;
        if (l.mode !== 'walk') return <Path key={i} d={d} fill="none" stroke={RIDE_COLOR} strokeWidth={2.5} strokeDasharray="1 7" strokeLinecap="round" />;
        return <Path key={i} d={d} fill="none" stroke={colors.primary} strokeWidth={2.6} strokeDasharray="7 7" strokeLinecap="round" strokeLinejoin="round" />;
      })}
      {rides.map((p, i) => (
        <Circle key={`r${i}`} cx={X(p.location.lng)} cy={Y(p.location.lat)} r={4.5} fill="#fff" stroke={RIDE_COLOR} strokeWidth={2} />
      ))}
      {pins.map((p, i) => (
        <G key={`p${i}`}>
          <Circle cx={p.x} cy={p.y} r={12} fill={p.ink} stroke="#F6EEDF" strokeWidth={2.5} strokeDasharray={p.offMap ? '3 3' : undefined} />
          <SvgText x={p.x} y={p.y + 4.5} fontFamily={fonts.bold} fontSize={12} fill="#fff" textAnchor="middle">
            {p.mark}
          </SvgText>
          <SvgText x={labels[i].x} y={labels[i].y} fontFamily={fonts.hand} fontSize={18} fill={p.ink} textAnchor={labels[i].anchor}>
            {labels[i].text}
          </SvgText>
        </G>
      ))}
    </Svg>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: 18, overflow: 'hidden', backgroundColor: '#F6EEDF', borderWidth: 1.5, borderColor: colors.ink },
});
