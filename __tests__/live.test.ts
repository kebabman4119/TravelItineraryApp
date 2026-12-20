import { cityAt, countdownText, joinNames, LIVE_START_ID, liveDay, liveWindow, whenText } from '../src/core/live';
import type { Attraction, Itinerary, ItineraryStop, RouteLeg } from '../src/core/types';

const leg = (min = 10): RouteLeg => ({ fromId: 'a', toId: 'b', mode: 'walk', distanceMeters: 500, durationMinutes: min, provider: 'estimate' });
const stop = (id: string, arrive: string, depart: string, extra: Partial<ItineraryStop> = {}): ItineraryStop => ({
  attractionId: id, arrive, start: arrive, depart, waitMinutes: 0, visitMinutes: 50,
  legIn: leg(), mustDo: false, isMealStop: false, suggested: false, ...extra,
});

/** 09:00 start; A 09:10-10:00, B 10:10-11:00, C 11:10-12:00; back 12:10; flight 14:00, 60 min buffer. */
function plan(extra: Partial<Itinerary> = {}): Itinerary {
  return {
    id: 'p', createdAt: '', endsAt: '12:10', slackMinutes: 50, didNotFit: [], warnings: [], sunsetMinutes: 1100,
    stops: [stop('A', '09:10', '10:00'), stop('B', '10:10', '11:00'), stop('C', '11:10', '12:00')],
    returnLeg: leg(),
    settings: {
      destinationId: 't', startPoint: { lat: 0, lng: 0 }, startPointName: 'Hotel', date: '2026-12-08', startTime: '09:00',
      endTime: '18:00', groupSize: 1, walking: 'moderate', budget: 'medium', transport: 'walk', interests: [], avoidFlaggedAreas: true,
      deadline: { kind: 'flight', returnPoint: { lat: 0, lng: 0 }, returnPointName: 'Airport', at: '14:00', bufferMinutes: 60 },
    },
    ...extra,
  };
}
const at = (time: string, date = '2026-12-08') => ({ date, time });
const m = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
const started = { [LIVE_START_ID]: '09:00' };

describe('live day', () => {
  it('waits for the trip day and the start time', () => {
    expect(liveDay(plan(), {}, at('10:00', '2026-12-07')).phase).toBe('not-trip-day');
    const before = liveDay(plan(), {}, at('08:30'));
    expect(before.phase).toBe('before-start');
    expect(before.rest.map((r) => r.attractionId)).toEqual(['A', 'B', 'C']);
  });

  it('is on the way to the first stop, then at it', () => {
    expect(liveDay(plan(), started, at('09:05'))).toMatchObject({ phase: 'heading', currentIndex: 0 });
    const here = liveDay(plan(), started, at('09:45'));
    expect(here).toMatchObject({ phase: 'here', behindMinutes: 0, severity: 'ok' });
    expect(here.rest[0].depart).toBe(m('10:00'));
  });

  it('counts the journey from when you actually set off', () => {
    const d = liveDay(plan(), { [LIVE_START_ID]: '09:20' }, at('09:25'));
    expect(d.phase).toBe('heading');
    expect(d.rest[0].arrive).toBe(m('09:30'));
  });

  it('moves the whole day earlier when you leave a place early', () => {
    const d = liveDay(plan(), { ...started, A: '09:40' }, at('09:42'));
    expect(d).toMatchObject({ phase: 'heading', currentIndex: 1 });
    expect(d.rest.map((r) => [r.attractionId, r.arrive])).toEqual([['B', m('09:50')], ['C', m('10:50')]]);
    expect(d.projectedEnd).toBe(m('11:50'));
  });

  it('pushes the rest back when you stay longer, and warns as the buffer is eaten', () => {
    // Still at A at 10:40: B 10:50, C 11:50, back 12:50 (inside the 13:00 leave-by).
    const ok = liveDay(plan(), started, at('10:40'));
    expect(ok).toMatchObject({ behindMinutes: 40, overMinutes: 0, severity: 'ok', projectedEnd: m('12:50') });
    expect(ok.rest[1]).toMatchObject({ arrive: m('10:50'), plannedArrive: m('10:10') });
    const tight = liveDay(plan(), started, at('11:10'));
    expect(tight.severity).toBe('tight');
    expect(tight.suggestSkip).toEqual(['C']);
  });

  it('flags a missed deadline and suggests skipping later stops, latest first, never a must-do', () => {
    const late = liveDay(plan(), started, at('12:00'));
    expect(late.severity).toBe('late');
    expect(late.suggestSkip).toEqual(['C', 'B']);
    const p = plan();
    p.stops[2].mustDo = true;
    expect(liveDay(p, started, at('11:10')).suggestSkip).toEqual(['B']);
  });

  it('lets the breathing room from the pace absorb a delay', () => {
    const p = plan();
    p.stops[1] = stop('B', '10:10', '11:10', { spareMinutes: 10 });
    p.stops[2] = stop('C', '11:20', '12:20', { spareMinutes: 10 });
    p.endsAt = '12:30';
    // 20 min late leaving A: both breathers go, the day still ends at 12:30.
    expect(liveDay(p, started, at('10:20')).projectedEnd).toBe(m('12:30'));
  });

  it('waits for a place that opens later instead of arriving early', () => {
    const p = plan();
    p.stops[1] = stop('B', '10:10', '11:30', { start: '10:40', waitMinutes: 30 });
    const d = liveDay(p, { ...started, A: '09:30' }, at('09:31'));
    expect(d.rest[0]).toMatchObject({ arrive: m('09:40'), start: m('10:40'), depart: m('11:30') });
  });

  it('flags a stop that will have closed by the time you get there', () => {
    const b = { id: 'B', hours: { weekly: { tue: [{ open: '09:00', close: '11:00' }] } } } as unknown as Attraction;
    const byId = new Map([['B', b]]);
    // 2026-12-08 is a Tuesday. On time, B (10:10-11:00) is fine; 30 min late it would close mid-visit.
    expect(liveDay(plan(), started, at('09:50'), byId).suggestSkip).toEqual([]);
    const late = liveDay(plan(), started, at('10:30'), byId);
    expect(late.severity).toBe('ok');
    expect(late.rest[1].closedThen).toBe(true);
    expect(late.suggestSkip).toEqual(['B']);
  });

  it('follows ticked-off stops to the return leg and the finish', () => {
    const all = { ...started, A: '10:00', B: '11:00', C: '12:00' };
    const back = liveDay(plan(), all, at('12:05'));
    expect(back).toMatchObject({ phase: 'returning', currentIndex: -1, projectedEnd: m('12:10') });
    expect(liveDay(plan(), all, at('12:30')).phase).toBe('finished');
    expect(liveDay(plan({ returnLeg: undefined }), all, at('12:05')).phase).toBe('finished');
  });

  it('uses the end time when there is no deadline', () => {
    const p = plan({ returnLeg: undefined, endsAt: '12:00' });
    p.settings = { ...p.settings, deadline: undefined, endTime: '12:30' };
    expect(liveDay(p, started, at('11:00')).severity).toBe('tight');
  });
});

describe('live helpers', () => {
  it('starts a live day now, rounded up to 5 minutes, for the chosen hours', () => {
    expect(liveWindow({ date: '2026-12-08', time: '10:42' })).toEqual({ date: '2026-12-08', startTime: '10:45', endTime: '14:45' });
    expect(liveWindow({ date: '2026-12-08', time: '21:00' }, 6).endTime).toBe('23:45');
  });

  it('finds the city you are standing in', () => {
    const lisbon = { id: 'lis', center: { lat: 38.72, lng: -9.14 }, bbox: [-9.23, 38.69, -9.09, 38.8] as [number, number, number, number] };
    const porto = { id: 'opo', center: { lat: 41.15, lng: -8.61 }, bbox: [-8.69, 41.13, -8.55, 41.19] as [number, number, number, number] };
    expect(cityAt([lisbon, porto], { lat: 38.71, lng: -9.13 })?.id).toBe('lis');
    expect(cityAt([lisbon, porto], { lat: 38.68, lng: -9.3 })?.id).toBe('lis'); // just outside the box, near
    expect(cityAt([lisbon, porto], { lat: 40.4, lng: -3.7 })).toBeUndefined(); // Madrid
  });

  it('formats countdowns and "when"', () => {
    expect(countdownText(125)).toBe('2 h 05 min');
    expect(countdownText(-5)).toBe('5 min ago');
    expect(whenText(600, 600)).toBe('now');
    expect(whenText(612, 600)).toBe('in 12 min');
    expect(whenText(700, 600)).toBe('at 11:40');
  });
});

describe('catching up', () => {
  it('prefers one stop that frees enough time over several', () => {
    const p = plan();
    p.stops[1] = stop('B', '10:10', '12:00', { visitMinutes: 110 });
    p.stops[2] = stop('C', '12:10', '12:40', { visitMinutes: 30 });
    p.endsAt = '12:50';
    // 50 min late leaving A: back 13:40, 40 min past 13:00. C saves 35, B saves 115: skip just B.
    expect(liveDay(p, started, at('10:50')).suggestSkip).toEqual(['B']);
  });
  it('lists names naturally', () => {
    expect(joinNames(['A', 'B', 'C'])).toBe('A, B and C');
    expect(joinNames(['A', 'B'])).toBe('A and B');
  });
});
