import { rainFromHourly } from '../src/services/weather';

const hourly = {
  time: ['2026-12-08T09:00', '2026-12-08T10:00', '2026-12-08T11:00', '2026-12-08T12:00', '2026-12-08T13:00'],
  precipitation_probability: [90, 10, 20, 70, null],
};

describe('rainFromHourly', () => {
  it('only looks at hours inside the trip window', () => {
    expect(rainFromHourly(hourly, { startTime: '10:00', endTime: '12:00' })).toEqual({
      rainExpected: false,
      maxProbability: 20,
    });
  });
  it('flags rain at or above 50%', () => {
    expect(rainFromHourly(hourly, { startTime: '10:00', endTime: '14:00' }).rainExpected).toBe(true);
  });
  it('treats missing data as no rain', () => {
    expect(rainFromHourly(hourly, { startTime: '13:00', endTime: '14:00' })).toEqual({
      rainExpected: false,
      maxProbability: undefined,
    });
  });
});
