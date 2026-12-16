import {
  budgetStatus, buildTimeline, emptyExtras, formatMoney, isValidTime, newId, noteIsEmpty, normalizeLink, normalizeTime,
  parseAmount, sanitizeExtras, settle, splitEvenly, type Expense, type Person, type Reservation,
} from '../src/core/tripExtras';
import type { Itinerary } from '../src/core/types';

const people: Person[] = [{ id: 'a', name: 'Ana' }, { id: 'b', name: 'Ben' }, { id: 'c', name: 'Cy' }];
const exp = (o: Partial<Expense>): Expense => ({ id: newId('e'), title: 't', amountCents: 0, category: 'food', paidBy: 'a', splitAmong: [], ...o });

describe('amounts', () => {
  it('parses what people type', () => {
    expect(parseAmount('12.50')).toBe(1250);
    expect(parseAmount('12,5')).toBe(1250);
    expect(parseAmount('$1,234.56')).toBe(123456);
    expect(parseAmount('1.234')).toBe(1234 * 100);
    expect(parseAmount('7')).toBe(700);
    expect(parseAmount('0')).toBeUndefined();
    expect(parseAmount('abc')).toBeUndefined();
    expect(parseAmount('')).toBeUndefined();
  });
  it('formats money', () => {
    expect(formatMoney(123456, 'EUR')).toBe('EUR 1,234.56');
    expect(formatMoney(5)).toBe('0.05');
    expect(formatMoney(-250)).toBe('-2.50');
  });
  it('splits to the exact cent', () => {
    expect(splitEvenly(1000, 3)).toEqual([334, 333, 333]);
    expect(splitEvenly(1000, 3).reduce((a, b) => a + b)).toBe(1000);
    expect(splitEvenly(5, 0)).toEqual([]);
  });
});

describe('settle', () => {
  it('works out who owes whom', () => {
    const s = settle([exp({ amountCents: 3000, paidBy: 'a' }), exp({ amountCents: 600, paidBy: 'b', splitAmong: ['b', 'c'], category: 'tickets' })], people);
    expect(s.totalCents).toBe(3600);
    expect(s.byCategory).toEqual({ food: 3000, tickets: 600 });
    // a paid 3000 for 3 => +2000; b paid 600 for b,c => 600-1000-300 = -700; c => -1000-300 = -1300
    expect(s.balances).toEqual({ a: 2000, b: -700, c: -1300 });
    expect(Object.values(s.balances).reduce((x, y) => x + y)).toBe(0);
    const paid = s.transfers.reduce((m, t) => ({ ...m, [t.from]: (m[t.from] ?? 0) + t.cents, [t.to]: (m[t.to] ?? 0) - t.cents }), {} as Record<string, number>);
    // paying the transfers clears every balance
    for (const p of people) expect(s.balances[p.id] + (paid[p.id] ?? 0)).toBe(0);
  });
  it('is empty with no expenses and ignores unknown people', () => {
    expect(settle([], people).transfers).toEqual([]);
    const s = settle([exp({ amountCents: 100, paidBy: 'ghost' })], people);
    expect(s.transfers).toEqual([]);
  });
  it('keeps odd cents balanced', () => {
    const s = settle([exp({ amountCents: 100, paidBy: 'a' })], people);
    expect(Object.values(s.balances).reduce((x, y) => x + y)).toBe(0);
  });
});

describe('budget', () => {
  it('reports status', () => {
    expect(budgetStatus(10, undefined).state).toBe('none');
    expect(budgetStatus(50, 100).state).toBe('ok');
    expect(budgetStatus(90, 100).state).toBe('near');
    expect(budgetStatus(101, 100)).toMatchObject({ state: 'over', remaining: -1 });
  });
});

describe('notes and links', () => {
  it('only accepts http(s) links', () => {
    expect(normalizeLink('example.com/tickets')).toBe('https://example.com/tickets');
    expect(normalizeLink('http://a.pt/x')).toBe('http://a.pt/x');
    expect(normalizeLink('javascript:alert(1)')).toBeUndefined();
    expect(normalizeLink('not a link')).toBeUndefined();
    expect(normalizeLink('localhost')).toBeUndefined();
    expect(normalizeLink('')).toBeUndefined();
  });
  it('knows an empty note', () => {
    expect(noteIsEmpty(undefined)).toBe(true);
    expect(noteIsEmpty({ text: ' ', links: [], checklist: [] })).toBe(true);
    expect(noteIsEmpty({ text: '', links: [], checklist: [{ id: '1', text: 'x', done: false }] })).toBe(false);
  });
});

describe('reservations on the timeline', () => {
  const plan = {
    stops: [
      { attractionId: 'castle', arrive: '10:00', depart: '11:30' },
      { attractionId: 'museum', arrive: '12:00', depart: '13:00' },
    ],
  } as unknown as Itinerary;
  const res = (o: Partial<Reservation>): Reservation => ({ id: newId('r'), title: 'Dinner', time: '20:00', durationMinutes: 90, ...o });

  it('merges in time order and puts the fixed point first on a tie', () => {
    const t = buildTimeline(plan, [res({ time: '10:00' }), res({ time: '08:30', title: 'Breakfast' })]);
    expect(t.map((e) => e.kind + ':' + e.at)).toEqual(['reservation:510', 'reservation:600', 'stop:600', 'stop:720']);
  });
  it('flags overlapping stops but not the place the reservation is at', () => {
    const [r1] = buildTimeline(plan, [res({ time: '11:00', durationMinutes: 90 })]).filter((e) => e.kind === 'reservation');
    expect(r1.kind === 'reservation' && r1.conflictsWith).toEqual(['castle', 'museum']);
    const [r2] = buildTimeline(plan, [res({ time: '10:30', durationMinutes: 30, attractionId: 'castle' })]).filter((e) => e.kind === 'reservation');
    expect(r2.kind === 'reservation' && r2.conflictsWith).toEqual([]);
  });
  it('no conflict when it ends as a stop starts', () => {
    const [r] = buildTimeline(plan, [res({ time: '08:00', durationMinutes: 120 })]).filter((e) => e.kind === 'reservation');
    expect(r.kind === 'reservation' && r.conflictsWith).toEqual([]);
  });
  it('validates times', () => {
    expect(isValidTime('9:05')).toBe(true);
    expect(isValidTime('24:00')).toBe(false);
    expect(isValidTime('12:60')).toBe(false);
    expect(isValidTime('noon')).toBe(false);
    expect(normalizeTime('9:05')).toBe('09:05');
  });
});

describe('saved data', () => {
  it('repairs damaged or old data', () => {
    expect(sanitizeExtras(undefined)).toEqual(emptyExtras());
    const e = sanitizeExtras({ people: [], expenses: [{ amountCents: 'x' }], budgetCents: -5, notes: 3 });
    expect(e.people).toEqual(emptyExtras().people);
    expect(e.expenses).toEqual([]);
    expect(e.budgetCents).toBeUndefined();
    expect(e.notes).toEqual({});
  });
  it('makes unique ids', () => {
    expect(new Set(Array.from({ length: 200 }, () => newId('x'))).size).toBe(200);
  });
});
