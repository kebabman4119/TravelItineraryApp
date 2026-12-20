import { DEFAULT_MEALS, mealsInWindow, mealTimesFor } from '../src/core/meals';
import { toMinutes } from '../src/core/time';

const kinds = (from: string, to: string, country?: string) =>
  mealsInWindow(toMinutes(from), toMinutes(to), mealTimesFor(country)).map((m) => m.kind);

describe('meal times', () => {
  it('uses local customs, and a default elsewhere', () => {
    expect(mealTimesFor('Spain').find((m) => m.kind === 'dinner')!.start).toBe(toMinutes('21:00'));
    expect(mealTimesFor(' czech republic ')).toBe(mealTimesFor('Czechia'));
    expect(mealTimesFor('Narnia')).toBe(DEFAULT_MEALS);
    expect(mealTimesFor(undefined)).toBe(DEFAULT_MEALS);
  });

  it('only counts meals the day really covers', () => {
    expect(kinds('08:00', '21:00')).toEqual(['breakfast', 'lunch', 'dinner']);
    expect(kinds('09:30', '18:45')).toEqual(['lunch']);
    expect(kinds('14:30', '18:00')).toEqual([]);
    expect(kinds('10:00', '16:00', 'Spain')).toEqual(['lunch']);
    expect(kinds('17:00', '21:30', 'Spain')).toEqual([]);
    expect(kinds('17:00', '21:30', 'United States')).toEqual(['dinner']);
  });
});
