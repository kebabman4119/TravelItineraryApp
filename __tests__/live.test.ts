import { countdownText, liveStatus } from '../src/core/live';
import type { Itinerary, ItineraryStop, RouteLeg } from '../src/core/types';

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

describe('live status', () => {
  it('waits for the trip day', () => {
    const s = liveStatus(plan(), [], at('10:00', '2026-12-07'));
    expect(s.phase).toBe('not-trip-day');
    expect(s.message).toContain('2026-12-08');
  });

  it('counts down to the deadline and the leave-by time', () => {
    const s = liveStatus(plan(), [], at('08:30'));
    expect(s.phase).toBe('before-start');
    expect(s.minutesToDeadline).toBe(330);
    expect(s.minutesToEnd).toBe(270); // 13:00 = flight minus buffer
  });

  it('is on schedule while within a stop’s planned time', () => {
    const s = liveStatus(plan(), [], at('09:45'));
    expect(s).toMatchObject({ phase: 'in-progress', currentIndex: 0, behindMinutes: 0, severity: 'ok' });
  });

  it('uses spare buffer quietly, then warns as the buffer is eaten', () => {
    // Still at A 40 min after its leave time: day ends 12:50, inside 13:00.
    expect(liveStatus(plan(), [], at('10:40'))).toMatchObject({ behindMinutes: 40, severity: 'ok', projectedEnd: 770 });
    // 70 min behind: back at 13:20, past leave-by 13:00 but before the 14:00 flight.
    const tight = liveStatus(plan(), [], at('11:10'));
    expect(tight.severity).toBe('tight');
    expect(tight.message).toContain('buffer');
    expect(tight.suggestSkip).toEqual(['C']);
  });

  it('flags a missed deadline and suggests skipping later stops, latest first', () => {
    const s = liveStatus(plan(), [], at('12:00'));
    expect(s.severity).toBe('late');
    expect(s.message).toContain('after your flight');
    expect(s.suggestSkip).toEqual(['C', 'B']);
  });

  it('never suggests skipping a must-do', () => {
    const p = plan();
    p.stops[2].mustDo = true;
    expect(liveStatus(p, [], at('11:10')).suggestSkip).toEqual(['B']);
  });

  it('lets planned waits absorb a delay', () => {
    const p = plan();
    p.stops[1].waitMinutes = 30;
    expect(liveStatus(p, [], at('10:30')).projectedEnd).toBe(730); // 12:10, unchanged
  });

  it('lets the breathing room from the pace absorb a delay', () => {
    const p = plan();
    p.stops[1].spareMinutes = 10;
    p.stops[2].spareMinutes = 10;
    expect(liveStatus(p, [], at('10:20')).projectedEnd).toBe(730); // 20 min late, 20 min spare later on
  });

  it('follows ticked-off stops to the return leg and the finish', () => {
    expect(liveStatus(plan(), ['A'], at('10:30'))).toMatchObject({ currentIndex: 1, behindMinutes: 0 });
    const back = liveStatus(plan(), ['A', 'B', 'C'], at('12:05'));
    expect(back.phase).toBe('returning');
    expect(back.message).toContain('Airport');
    expect(liveStatus(plan(), ['A', 'B', 'C'], at('12:30')).phase).toBe('finished');
  });

  it('uses the end time when there is no deadline', () => {
    const p = plan({ returnLeg: undefined, endsAt: '12:00' });
    p.settings = { ...p.settings, deadline: undefined, endTime: '12:30' };
    const s = liveStatus(p, [], at('11:00'));
    expect(s.minutesToDeadline).toBeUndefined();
    expect(s.severity).toBe('tight');
    expect(s.message).toContain('past 12:30');
  });

  it('formats countdowns', () => {
    expect(countdownText(125)).toBe('2 h 05 min');
    expect(countdownText(9)).toBe('9 min');
    expect(countdownText(-5)).toBe('5 min ago');
  });
});
