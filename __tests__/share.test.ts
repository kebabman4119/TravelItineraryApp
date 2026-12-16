import { planToHtml, planToText } from '../src/core/share';
import { emptyExtras } from '../src/core/tripExtras';
import type { Attraction, Itinerary } from '../src/core/types';

const plan = {
  settings: { date: '2026-12-20', startTime: '09:00', startPointName: 'Hotel' },
  endsAt: '15:00',
  stops: [{ attractionId: 'a1', arrive: '09:30', depart: '10:30', visitMinutes: 60 }],
  didNotFit: [{ attractionId: 'a2', reason: 'not-enough-time', mustDo: false }],
} as unknown as Itinerary;
const byId = new Map([['a1', { id: 'a1', name: 'Castle <&>' }], ['a2', { id: 'a2', name: 'Museum' }]]) as unknown as Map<string, Attraction>;

it('writes readable text with notes, reservations and spending', () => {
  const extras = emptyExtras();
  extras.notes.a1 = { text: 'Bring ID', links: ['https://tickets.example/x'], checklist: [{ id: '1', text: 'Tickets', done: true }] };
  extras.reservations.push({ id: 'r', title: 'Dinner', time: '09:45', durationMinutes: 60, confirmation: 'ABC' });
  extras.expenses.push({ id: 'e', title: 'Lunch', amountCents: 2000, category: 'food', paidBy: 'me', splitAmong: [] });
  const t = planToText({ plan, byId, cityName: 'Porto', extras, includeMoney: true });
  expect(t).toContain('Porto on 2026-12-20');
  expect(t).toContain('09:30  Castle');
  expect(t).toContain('Bring ID');
  expect(t).toContain('[x] Tickets');
  expect(t).toContain('Reservation: Dinner');
  expect(t).toContain('Confirmation: ABC');
  expect(t).toContain('Overlaps with Castle');
  expect(t).toContain('Spent so far: 20.00');
  expect(t).toContain("Didn't fit: Museum");
  expect(planToText({ plan, byId, cityName: 'Porto', extras }).includes('Spent so far')).toBe(false);
});

it('makes a script-free HTML page that escapes everything', () => {
  const extras = emptyExtras();
  extras.notes.a1 = { text: '<script>alert(1)</script>', links: ['https://a.example/?q="x"'], checklist: [] };
  const h = planToHtml({ plan, byId, cityName: 'Po<rto', extras });
  expect(h).not.toMatch(/<script/i);
  expect(h).toContain('Castle &lt;&amp;&gt;');
  expect(h).toContain('Po&lt;rto');
  expect(h).toContain('&quot;x&quot;');
  expect(h).toContain('<a href="https://a.example/?q=&quot;x&quot;"');
});
