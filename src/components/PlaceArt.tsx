/**
 * The picture for a place with no real photo: a small "golden hour" postcard
 * scene drawn in the place's category colors (a skyline for city places, hills
 * or waves for nature and beaches), different for every place, with the
 * category icon. It is labelled as an illustration so nobody mistakes it for a photo.
 */
import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

import type { Category } from '../core/types';
import { Icon } from './Icon';
import { CATEGORY_STYLE, colors } from './theme';

/** Pure: blend a #rrggbb color toward white (t > 0) or black (t < 0). */
export function shade(hex: string, t: number): string {
  const n = parseInt(hex.slice(1), 16);
  const to = t > 0 ? 255 : 0;
  const k = Math.abs(t);
  const ch = (v: number) => Math.round(v + (to - v) * k).toString(16).padStart(2, '0');
  return `#${ch((n >> 16) & 255)}${ch((n >> 8) & 255)}${ch(n & 255)}`;
}

/** Pure: a small seeded random generator, so a place always gets the same scene. */
export function seeded(text: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

const W = 400;
const H = 240;

/** A skyline: blocks of varied height, some with a dome, a spire or a pitched roof. */
function skyline(rnd: () => number, base: number, minH: number, maxH: number): string {
  let d = `M0 ${H} L0 ${base}`;
  let x = 0;
  while (x < W) {
    const w = 22 + rnd() * 38;
    const top = base - (minH + rnd() * (maxH - minH));
    const roof = rnd();
    d += ` L${x.toFixed(1)} ${top.toFixed(1)}`;
    if (roof < 0.18) {
      // dome
      d += ` Q${(x + w / 2).toFixed(1)} ${(top - w * 0.6).toFixed(1)} ${(x + w).toFixed(1)} ${top.toFixed(1)}`;
    } else if (roof < 0.3) {
      // spire
      d += ` L${(x + w / 2 - 3).toFixed(1)} ${top.toFixed(1)} L${(x + w / 2).toFixed(1)} ${(top - 34).toFixed(1)} L${(x + w / 2 + 3).toFixed(1)} ${top.toFixed(1)} L${(x + w).toFixed(1)} ${top.toFixed(1)}`;
    } else if (roof < 0.5) {
      // pitched roof
      d += ` L${(x + w / 2).toFixed(1)} ${(top - w * 0.35).toFixed(1)} L${(x + w).toFixed(1)} ${top.toFixed(1)}`;
    } else d += ` L${(x + w).toFixed(1)} ${top.toFixed(1)}`;
    x += w;
  }
  return `${d} L${W} ${H} Z`;
}

/** Rolling hills (or, flatter, waves). */
function hills(rnd: () => number, base: number, amp: number, bumps: number): string {
  const step = W / bumps;
  let d = `M0 ${H} L0 ${base}`;
  for (let i = 0; i < bumps; i++) {
    const cx = i * step + step / 2;
    const peak = base - amp * (0.5 + rnd() * 0.7);
    d += ` Q${cx.toFixed(1)} ${peak.toFixed(1)} ${((i + 1) * step).toFixed(1)} ${base.toFixed(1)}`;
  }
  return `${d} L${W} ${H} Z`;
}

const NATURE: Category[] = ['nature', 'beaches'];

function PlaceArtImpl({ id, category, label = true, thumb = false }: { id: string; category: Category; label?: boolean; thumb?: boolean }) {
  const style = CATEGORY_STYLE[category];
  const c = style.color;
  const rnd = seeded(id);
  // Left or right third, so the sun never sits behind the icon in the middle.
  const sunX = rnd() < 0.5 ? 55 + rnd() * 80 : 265 + rnd() * 80;
  const sunY = 60 + rnd() * 40;
  const sunR = 26 + rnd() * 14;
  const night = category === 'nightlife';
  const outdoors = NATURE.includes(category);
  const sky = night ? [shade(c, -0.35), shade(c, 0.1)] : [shade(colors.sun, 0.55), shade(c, 0.35)];
  const far = shade(c, 0.15);
  const mid = shade(c, -0.15);
  const near = shade(c, -0.45);
  const layers = outdoors
    ? category === 'beaches'
      ? [hills(rnd, 150, 26, 3), hills(rnd, 185, 10, 7), hills(rnd, 210, 6, 9)]
      : [hills(rnd, 140, 60, 3), hills(rnd, 175, 40, 4), hills(rnd, 205, 24, 6)]
    : [skyline(rnd, 160, 20, 70), skyline(rnd, 190, 15, 55), hills(rnd, 215, 8, 5)];
  const stars = night ? Array.from({ length: 14 }, () => [rnd() * W, rnd() * 110, 0.8 + rnd() * 1.4]) : [];

  return (
    <View style={StyleSheet.absoluteFill} accessible accessibilityRole="image" accessibilityLabel={`Illustration for a ${style.label.toLowerCase()} place. No photo available yet.`}>
      <Svg width="100%" height="100%" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice">
        <Defs>
          <LinearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={sky[0]} />
            <Stop offset="1" stopColor={sky[1]} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width={W} height={H} fill="url(#sky)" />
        {stars.map(([x, y, r], i) => (
          <Circle key={i} cx={x} cy={y} r={r} fill="#FFFFFF" opacity={0.8} />
        ))}
        <Circle cx={sunX} cy={sunY} r={sunR + 14} fill={night ? '#FFFFFF' : colors.sun} opacity={0.18} />
        <Circle cx={sunX} cy={sunY} r={sunR} fill={night ? '#F6EBD9' : colors.sun} opacity={night ? 0.95 : 0.9} />
        <Path d={layers[0]} fill={far} opacity={0.75} />
        <Path d={layers[1]} fill={mid} />
        <Path d={layers[2]} fill={near} />
      </Svg>
      <View style={[styles.iconWrap, thumb && styles.iconWrapThumb]} pointerEvents="none">
        {thumb ? (
          <Icon name={style.icon} size={18} color="#FFFFFF" />
        ) : (
          <View style={styles.iconBubble}>
            <Icon name={style.icon} size={30} color="#FFFFFF" strokeWidth={1.75} />
          </View>
        )}
      </View>
      {label ? (
        <Text style={styles.label} numberOfLines={1}>
          Illustration · no photo yet
        </Text>
      ) : null}
    </View>
  );
}

export const PlaceArt = memo(PlaceArtImpl);

const styles = StyleSheet.create({
  iconWrap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', paddingBottom: 70 },
  iconWrapThumb: { paddingBottom: 0 },
  iconBubble: { width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.22)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.45)' },
  label: { position: 'absolute', right: 8, bottom: 6, fontSize: 12, color: '#fff', backgroundColor: 'rgba(0,0,0,0.45)', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 4, overflow: 'hidden' },
});
