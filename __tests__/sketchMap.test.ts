import { shortLabel, sketchLayout, smoothPath } from '../src/components/SketchMap';
import type { MapData } from '../src/core/mapHtml';

const pt = (kind: MapData['points'][number]['kind'], label: string, lat: number, lng: number) => ({ kind, label, name: `${label} place`, location: { lat, lng } });
const data = (points: MapData['points']): MapData => ({ points, legs: [], neighborhoods: { type: 'FeatureCollection', features: [] } });

describe('sketch map', () => {
  it('pins a far-away start to the edge instead of shrinking the stops', () => {
    const d = data([pt('start', 'S', 38.77, -9.13), pt('stop', '1', 38.713, -9.133), pt('stop', '2', 38.715, -9.125)]);
    const l = sketchLayout(d, 360, 300)!;
    const [start, one, two] = l.pins;
    expect(start.offMap).toBe(true);
    expect(start.label).toBe('from S place');
    expect(one.offMap).toBe(false);
    // The two stops spread across the sketch rather than sitting together in a corner.
    expect(Math.abs(two.x - one.x)).toBeGreaterThan(150);
  });
  it('keeps a nearby start on the sketch', () => {
    const d = data([pt('start', 'S', 38.712, -9.14), pt('stop', '1', 38.713, -9.133), pt('stop', '2', 38.715, -9.125)]);
    expect(sketchLayout(d, 360, 300)!.pins[0].offMap).toBe(false);
  });
  it('shortens names and smooths lines', () => {
    expect(shortLabel('Castelo de São Jorge (Lisbon Castle)')).toBe('Castelo de São Jorge');
    expect(shortLabel('MAAT – Museum of Art, Architecture and Technology')).toBe('MAAT – Museum of…');
    expect(smoothPath([[0, 0], [10, 10], [20, 0]])).toBe('M0.0 0.0 Q10.0 10.0 15.0 5.0 L20.0 0.0');
  });
});
