import { monthBefore, policePoly, rateAreas, ringAreaKm2 } from '../src/core/crime';

const area = (id: string, count: number, areaKm2 = 1) => ({ id, count, areaKm2 });

describe('rateAreas', () => {
  it('marks only the clearly highest areas as elevated, relative to the city', () => {
    const r = rateAreas([area('a', 300), area('b', 40), area('c', 35), area('d', 30), area('e', 28), area('f', 25), area('g', 20), area('h', 18)])!;
    expect(r.filter((x) => x.level === 'elevated').map((x) => x.id)).toEqual(['a']);
    expect(r.find((x) => x.id === 'h')!.level).toBe('low');
  });
  it('rates nobody elevated when areas are alike', () => {
    const r = rateAreas([area('a', 30), area('b', 31), area('c', 29), area('d', 30), area('e', 32), area('f', 28)])!;
    expect(r.every((x) => x.level === 'low')).toBe(true);
  });
  it('compares per km², so a big area is not penalised for size', () => {
    const r = rateAreas([area('big', 100, 20), area('s1', 30, 1), area('s2', 25, 1), area('s3', 20, 1), area('s4', 18, 1), area('s5', 15, 1)])!;
    expect(r.find((x) => x.id === 'big')!.level).toBe('low');
  });
  it('says nothing when there is too little to compare', () => {
    expect(rateAreas([area('a', 100), area('b', 5)])).toBeUndefined();
    expect(rateAreas([area('a', 2), area('b', 3), area('c', 1), area('d', 0), area('e', 2)])).toBeUndefined();
    expect(rateAreas([])).toBeUndefined();
  });
  it('ignores slivers and never returns "high"', () => {
    const r = rateAreas([area('sliver', 500, 0.001), area('a', 50), area('b', 40), area('c', 30), area('d', 20), area('e', 10)])!;
    expect(r.find((x) => x.id === 'sliver')).toBeUndefined();
    expect(r.some((x) => (x.level as string) === 'high')).toBe(false);
  });
});

it('computes area and poly strings', () => {
  const ring: [number, number][] = [[0, 51], [0.01, 51], [0.01, 51.01], [0, 51.01], [0, 51]];
  expect(ringAreaKm2(ring)).toBeGreaterThan(0.6);
  expect(ringAreaKm2(ring)).toBeLessThan(0.8);
  expect(policePoly(ring)).toBe('51.00000,0.00000:51.00000,0.01000:51.01000,0.01000:51.01000,0.00000');
  const many = Array.from({ length: 101 }, (_, i): [number, number] => [i * 0.001, 51 + (i % 2) * 0.001]);
  many.push(many[0]);
  expect(policePoly(many, 24).split(':').length).toBeLessThanOrEqual(26);
  expect(monthBefore('2025-01')).toBe('2024-12');
  expect(monthBefore('2025-10')).toBe('2025-09');
});
