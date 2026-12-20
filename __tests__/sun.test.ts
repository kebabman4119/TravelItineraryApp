import { sunsetMinutesAt } from '../src/core/sun';

describe('sunsetMinutesAt', () => {
  it('Lisbon in December is about 17:17', () => {
    const m = sunsetMinutesAt('2026-12-20', 38.7223, -9.1393, 'Europe/Lisbon')!;
    expect(Math.abs(m - (17 * 60 + 17))).toBeLessThanOrEqual(3);
  });
  it('Lisbon in June (summer time) is about 21:05', () => {
    const m = sunsetMinutesAt('2026-06-21', 38.7223, -9.1393, 'Europe/Lisbon')!;
    expect(Math.abs(m - (21 * 60 + 5))).toBeLessThanOrEqual(3);
  });
  it('Key West in December is about 17:45', () => {
    const m = sunsetMinutesAt('2026-12-20', 24.5551, -81.78, 'America/New_York')!;
    expect(Math.abs(m - (17 * 60 + 45))).toBeLessThanOrEqual(4);
  });
  it('has no sunset in polar night', () => {
    expect(sunsetMinutesAt('2026-12-20', 78.2, 15.6, 'Arctic/Longyearbyen')).toBeUndefined();
  });
});
