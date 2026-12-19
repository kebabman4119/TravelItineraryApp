/**
 * Plain-TypeScript logic for the extras around a plan: per-stop notes, links and
 * checklists, expenses split between people, and reservations on the timeline.
 * No React and no storage here, so it is easy to test.
 */
import { fromMinutes, toMinutes } from './time';
import type { Itinerary } from './types';

// ---------- Stop notes ----------

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface StopNote {
  text: string;
  links: string[];
  checklist: ChecklistItem[];
}

export const emptyNote = (): StopNote => ({ text: '', links: [], checklist: [] });

export const noteIsEmpty = (n?: StopNote): boolean => !n || (!n.text.trim() && !n.links.length && !n.checklist.length);

/** Turns what the user typed into a safe http(s) link, or undefined if it isn't one. */
export function normalizeLink(input: string): string | undefined {
  const raw = input.trim();
  if (!raw || /\s/.test(raw)) return undefined;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  try {
    const u = new URL(withScheme);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return undefined;
    if (!u.hostname.includes('.')) return undefined;
    return u.toString();
  } catch {
    return undefined;
  }
}

// ---------- People and money ----------

export interface Person {
  id: string;
  name: string;
}

export type ExpenseCategory = 'food' | 'tickets' | 'transport' | 'shopping' | 'lodging' | 'other';
export const EXPENSE_CATEGORIES: ExpenseCategory[] = ['food', 'tickets', 'transport', 'shopping', 'lodging', 'other'];

export interface Expense {
  id: string;
  title: string;
  /** Whole cents (or the currency's smallest unit), so sums never drift. */
  amountCents: number;
  category: ExpenseCategory;
  paidBy: string;
  /** People sharing the cost equally. Empty means everyone. */
  splitAmong: string[];
  attractionId?: string;
}

/** "12.50" or "12,50" or "$12.5" to 1250. Returns undefined for anything that isn't a positive amount. */
export function parseAmount(input: string): number | undefined {
  const cleaned = input.replace(/[^\d.,]/g, '');
  if (!cleaned) return undefined;
  const lastSep = Math.max(cleaned.lastIndexOf('.'), cleaned.lastIndexOf(','));
  let whole = cleaned;
  let frac = '';
  // A separator followed by 1-2 digits is the decimal point; otherwise it groups thousands.
  if (lastSep >= 0 && cleaned.length - lastSep - 1 <= 2) {
    whole = cleaned.slice(0, lastSep);
    frac = cleaned.slice(lastSep + 1);
  }
  const digits = whole.replace(/[.,]/g, '') || '0';
  const cents = Number(digits) * 100 + Number((frac + '00').slice(0, 2));
  return Number.isFinite(cents) && cents > 0 ? cents : undefined;
}

export function formatMoney(cents: number, currency = ''): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const text = `${Math.floor(abs / 100).toLocaleString('en-US')}.${String(abs % 100).padStart(2, '0')}`;
  return `${sign}${currency ? currency + ' ' : ''}${text}`;
}

/** Splits an amount into equal shares that add up exactly; the first people get the odd cents. */
export function splitEvenly(cents: number, count: number): number[] {
  if (count <= 0) return [];
  const base = Math.floor(cents / count);
  const extra = cents - base * count;
  return Array.from({ length: count }, (_, i) => base + (i < extra ? 1 : 0));
}

export interface Transfer {
  from: string;
  to: string;
  cents: number;
}

export interface Settlement {
  totalCents: number;
  /** Positive: is owed money. Negative: owes money. */
  balances: Record<string, number>;
  byCategory: Partial<Record<ExpenseCategory, number>>;
  transfers: Transfer[];
}

export function settle(expenses: Expense[], people: Person[]): Settlement {
  const ids = people.map((p) => p.id);
  const balances: Record<string, number> = Object.fromEntries(ids.map((id) => [id, 0]));
  const byCategory: Partial<Record<ExpenseCategory, number>> = {};
  let total = 0;
  for (const e of expenses) {
    total += e.amountCents;
    byCategory[e.category] = (byCategory[e.category] ?? 0) + e.amountCents;
    const sharers = (e.splitAmong.length ? e.splitAmong : ids).filter((id) => id in balances);
    if (!(e.paidBy in balances) || !sharers.length) continue;
    balances[e.paidBy] += e.amountCents;
    splitEvenly(e.amountCents, sharers.length).forEach((share, i) => (balances[sharers[i]] -= share));
  }
  // Greedy matching: the biggest debtor pays the biggest creditor, which keeps transfers few.
  const debtors = ids.filter((id) => balances[id] < 0).map((id) => ({ id, left: -balances[id] }));
  const creditors = ids.filter((id) => balances[id] > 0).map((id) => ({ id, left: balances[id] }));
  const transfers: Transfer[] = [];
  while (debtors.length && creditors.length) {
    debtors.sort((a, b) => b.left - a.left);
    creditors.sort((a, b) => b.left - a.left);
    const d = debtors[0];
    const c = creditors[0];
    const cents = Math.min(d.left, c.left);
    transfers.push({ from: d.id, to: c.id, cents });
    d.left -= cents;
    c.left -= cents;
    if (d.left === 0) debtors.shift();
    if (c.left === 0) creditors.shift();
  }
  return { totalCents: total, balances, byCategory, transfers };
}

export type BudgetStatus = { state: 'none' } | { state: 'ok' | 'near' | 'over'; spent: number; budget: number; remaining: number };

/** "near" means 90% or more of the budget is used. */
export function budgetStatus(spentCents: number, budgetCents?: number): BudgetStatus {
  if (!budgetCents || budgetCents <= 0) return { state: 'none' };
  const state = spentCents > budgetCents ? 'over' : spentCents >= budgetCents * 0.9 ? 'near' : 'ok';
  return { state, spent: spentCents, budget: budgetCents, remaining: budgetCents - spentCents };
}

// ---------- Reservations ----------

export interface Reservation {
  id: string;
  title: string;
  /** Local wall-clock time in the destination's zone. */
  time: string;
  durationMinutes: number;
  confirmation?: string;
  notes?: string;
  /** The place it is at, if it is one of the attractions. */
  attractionId?: string;
}

export type TimelineEntry =
  | { kind: 'stop'; at: number; end: number; attractionId: string }
  | { kind: 'reservation'; at: number; end: number; reservation: Reservation; conflictsWith: string[] };

/**
 * Merges the plan's stops and the user's reservations into one list in time order.
 * A reservation is never moved by the planner; instead it shows which stops it overlaps.
 */
export function buildTimeline(plan: Itinerary, reservations: Reservation[]): TimelineEntry[] {
  const stops = plan.stops.map((s) => ({ attractionId: s.attractionId, from: toMinutes(s.arrive), to: toMinutes(s.depart) }));
  const entries: TimelineEntry[] = stops.map((s) => ({ kind: 'stop', at: s.from, end: s.to, attractionId: s.attractionId }));
  for (const r of reservations) {
    const at = toMinutes(r.time);
    const end = at + Math.max(0, r.durationMinutes);
    const conflictsWith = stops.filter((s) => s.attractionId !== r.attractionId && at < s.to && s.from < end).map((s) => s.attractionId);
    entries.push({ kind: 'reservation', at, end, reservation: r, conflictsWith });
  }
  // At the same minute, the reservation comes first: it is the fixed point.
  return entries.sort((a, b) => a.at - b.at || (a.kind === b.kind ? 0 : a.kind === 'reservation' ? -1 : 1));
}

export function isValidTime(t: string): boolean {
  if (!/^\d{1,2}:\d{2}$/.test(t.trim())) return false;
  const [h, m] = t.trim().split(':').map(Number);
  return h >= 0 && h < 24 && m >= 0 && m < 60;
}

export const normalizeTime = (t: string): string => fromMinutes(toMinutes(t.trim().padStart(5, '0')));

// ---------- Everything together, saved per trip day ----------

export interface TripExtras {
  /** Notes by attraction id. */
  notes: Record<string, StopNote>;
  people: Person[];
  expenses: Expense[];
  /** Whole cents; undefined when the user hasn't set a budget. */
  budgetCents?: number;
  currency: string;
  reservations: Reservation[];
}

export const emptyExtras = (): TripExtras => ({
  notes: {},
  people: [{ id: 'me', name: 'Me' }],
  expenses: [],
  currency: '',
  reservations: [],
});

let counter = 0;
/** Short unique id; fine for on-device data without accounts. */
export const newId = (prefix: string): string => `${prefix}-${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

/** Fills in anything missing from older or damaged saved data. */
export function sanitizeExtras(raw: unknown): TripExtras {
  const base = emptyExtras();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Partial<TripExtras>;
  const people = Array.isArray(r.people) && r.people.length ? r.people.filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string') : base.people;
  return {
    notes: r.notes && typeof r.notes === 'object' ? r.notes : {},
    people: people.length ? people : base.people,
    expenses: Array.isArray(r.expenses) ? r.expenses.filter((e) => e && Number.isFinite(e.amountCents)) : [],
    budgetCents: typeof r.budgetCents === 'number' && r.budgetCents > 0 ? r.budgetCents : undefined,
    currency: typeof r.currency === 'string' ? r.currency : '',
    reservations: Array.isArray(r.reservations) ? r.reservations.filter((x) => x && typeof x.time === 'string') : [],
  };
}
