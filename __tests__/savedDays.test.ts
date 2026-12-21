import { MAX_SAVED_DAYS, sameSavedDay, splitSavedDays, upsertSavedDay, type SavedDay } from '../src/core/savedDays';

const day = (key: string, date: string, startTime = '10:00', extra: Partial<SavedDay> = {}): SavedDay => ({
  key,
  settings: { destinationId: 'lisbon', date, startTime, endTime: '16:00' } as SavedDay['settings'],
  swipes: [],
  pinnedIds: [],
  removedIds: [],
  cityName: 'Lisbon',
  stopCount: 3,
  endsAt: '15:40',
  savedAt: '2026-12-20T10:00:00Z',
  ...extra,
});

describe('saved days', () => {
  it('keeps one entry per trip, newest first', () => {
    let list = upsertSavedDay([], day('a', '2026-12-21'));
    list = upsertSavedDay(list, day('b', '2026-12-22'));
    list = upsertSavedDay(list, day('a', '2026-12-21', '10:00', { stopCount: 5 }));
    expect(list.map((d) => d.key)).toEqual(['a', 'b']);
    expect(list[0].stopCount).toBe(5);
  });

  it('drops the oldest past the limit', () => {
    let list: SavedDay[] = [];
    for (let i = 0; i < MAX_SAVED_DAYS + 3; i++) list = upsertSavedDay(list, day(`k${i}`, '2026-12-21'));
    expect(list).toHaveLength(MAX_SAVED_DAYS);
    expect(list[0].key).toBe(`k${MAX_SAVED_DAYS + 2}`);
  });

  it('splits coming up (soonest first) from past (latest first)', () => {
    const list = [day('old', '2026-11-14'), day('soon', '2026-12-21', '15:00'), day('later', '2026-12-29'), day('today-am', '2026-12-21', '09:00'), day('older', '2026-10-02')];
    const { upcoming, past } = splitSavedDays(list, '2026-12-21');
    expect(upcoming.map((d) => d.key)).toEqual(['today-am', 'soon', 'later']);
    expect(past.map((d) => d.key)).toEqual(['old', 'older']);
  });

  it('ignores the save time when checking for changes', () => {
    expect(sameSavedDay(day('a', '2026-12-21'), day('a', '2026-12-21', '10:00', { savedAt: 'later' }))).toBe(true);
    expect(sameSavedDay(day('a', '2026-12-21'), day('a', '2026-12-21', '10:00', { stopCount: 4 }))).toBe(false);
    expect(sameSavedDay(undefined, day('a', '2026-12-21'))).toBe(false);
  });
});
