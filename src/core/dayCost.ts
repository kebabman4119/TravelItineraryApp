/**
 * A rough cost for one planned day: entry tickets, food, transit fares and taxis.
 * The app has no real prices (OpenStreetMap only says free / $ / $$ / $$$), so
 * these are typical amounts per price level, scaled to the local currency by a
 * rough price factor. Always shown as "about", never as a quote.
 * Plain TypeScript, no React, so it is easy to test.
 */
import type { Attraction, CostLevel, Itinerary, RouteLeg } from './types';
import { budgetStatus, formatMoney, type BudgetStatus } from './tripExtras';

/** Typical prices for one person, in US-dollar-like units (whole units, not cents). */
export const TYPICAL_PRICES = {
  /** Entry ticket by the place's price level. */
  entry: [0, 10, 20, 40] as Record<CostLevel, number>,
  /** A meal or food stop by its price level. A meal stop with no price level is counted as "$". */
  meal: [0, 15, 30, 60] as Record<CostLevel, number>,
  /** One line ridden on public transport. */
  transitFare: 3,
  /** Taxi: flag fall, per km, and the least a ride costs. */
  taxiBase: 4,
  taxiPerKm: 2,
  taxiMin: 8,
};

/**
 * How many local units buy roughly what 1 unit buys in the table above. This mixes
 * the exchange rate with local price levels, rounded; it is a ballpark, not a rate.
 */
const PRICE_FACTOR: Record<string, number> = {
  USD: 1, EUR: 1, GBP: 0.85, CHF: 1.2, CAD: 1.3, AUD: 1.5, NZD: 1.6,
  JPY: 120, KRW: 1200, CNY: 5, HKD: 7, TWD: 25, SGD: 1.3,
  THB: 20, VND: 15000, IDR: 9000, MYR: 3, PHP: 35, INR: 40,
  MXN: 12, BRL: 3, ARS: 600, CLP: 650, COP: 2500, PEN: 2.5,
  CZK: 18, PLN: 3, HUF: 250, SEK: 10, NOK: 11, DKK: 7, ISK: 150,
  TRY: 20, ILS: 3.5, AED: 3.5, ZAR: 12, EGP: 20, MAD: 6,
};

const COUNTRY_CURRENCY: Record<string, string> = {
  'united states': 'USD', 'united states of america': 'USD', usa: 'USD',
  'united kingdom': 'GBP', switzerland: 'CHF', canada: 'CAD', australia: 'AUD', 'new zealand': 'NZD',
  japan: 'JPY', 'south korea': 'KRW', china: 'CNY', 'hong kong': 'HKD', taiwan: 'TWD', singapore: 'SGD',
  thailand: 'THB', vietnam: 'VND', 'viet nam': 'VND', indonesia: 'IDR', malaysia: 'MYR', philippines: 'PHP', india: 'INR',
  mexico: 'MXN', brazil: 'BRL', argentina: 'ARS', chile: 'CLP', colombia: 'COP', peru: 'PEN',
  czechia: 'CZK', 'czech republic': 'CZK', poland: 'PLN', hungary: 'HUF', sweden: 'SEK', norway: 'NOK', denmark: 'DKK', iceland: 'ISK',
  turkey: 'TRY', türkiye: 'TRY', israel: 'ILS', 'united arab emirates': 'AED', 'south africa': 'ZAR', egypt: 'EGP', morocco: 'MAD',
  portugal: 'EUR', spain: 'EUR', france: 'EUR', germany: 'EUR', italy: 'EUR', netherlands: 'EUR', belgium: 'EUR',
  austria: 'EUR', ireland: 'EUR', greece: 'EUR', finland: 'EUR', croatia: 'EUR', slovakia: 'EUR', slovenia: 'EUR',
  estonia: 'EUR', latvia: 'EUR', lithuania: 'EUR', luxembourg: 'EUR', malta: 'EUR', cyprus: 'EUR',
};

/** The usual currency code for a country name ("Canada" to "CAD"), if the app knows it. */
export function currencyForCountry(country?: string): string | undefined {
  return country ? COUNTRY_CURRENCY[country.trim().toLowerCase()] : undefined;
}

/** True if the estimate can be scaled to this currency; otherwise it uses dollar/euro-level prices. */
export const knowsCurrency = (currency?: string) => !!currency && currency.toUpperCase() in PRICE_FACTOR;

export type CostLine = 'entries' | 'food' | 'transit' | 'taxi';
export const COST_LINES: CostLine[] = ['entries', 'food', 'transit', 'taxi'];
export const COST_LINE_LABEL: Record<CostLine, string> = { entries: 'Entries', food: 'Food', transit: 'Transit', taxi: 'Taxi' };

export interface DayCost {
  /** Cents in the trip's currency, rounded to whole units. */
  totalCents: number;
  lines: Record<CostLine, number>;
  /** Taxi rides and transit lines counted, for the "how we guessed" line. */
  taxiRides: number;
  transitRides: number;
  /** False when the currency is blank or unknown, so dollar/euro-level prices were used. */
  scaled: boolean;
}

/** A leg's mode as the plan shows it: a transit leg with no real line is a taxi. */
export function legKind(leg: RouteLeg): 'walk' | 'transit' | 'taxi' {
  if (leg.mode === 'walk') return 'walk';
  if (leg.mode === 'taxi') return 'taxi';
  return leg.ride ? 'transit' : 'taxi';
}

const isFood = (a: Attraction, mealStop: boolean) => mealStop || a.categories[0] === 'food';

/** Rough cost for one person of the planned day, including the ride back to the deadline point. */
export function estimateDayCost(plan: Itinerary, byId: Map<string, Attraction>, currency?: string): DayCost {
  const code = currency?.trim().toUpperCase();
  const scaled = !!code && code in PRICE_FACTOR;
  const factor = scaled ? PRICE_FACTOR[code] : 1;
  const units: Record<CostLine, number> = { entries: 0, food: 0, transit: 0, taxi: 0 };
  let taxiRides = 0;
  let transitRides = 0;

  const addLeg = (leg?: RouteLeg) => {
    if (!leg) return;
    const kind = legKind(leg);
    if (kind === 'transit') {
      const lines = leg.ride?.change ? 2 : 1;
      transitRides += lines;
      units.transit += lines * TYPICAL_PRICES.transitFare;
    } else if (kind === 'taxi') {
      taxiRides += 1;
      const km = leg.distanceMeters / 1000;
      units.taxi += Math.max(TYPICAL_PRICES.taxiMin, TYPICAL_PRICES.taxiBase + TYPICAL_PRICES.taxiPerKm * km);
    }
  };

  for (const st of plan.stops) {
    addLeg(st.legIn);
    const a = byId.get(st.attractionId);
    if (!a) continue;
    if (isFood(a, st.isMealStop)) {
      const level: CostLevel = st.isMealStop && a.cost === 0 ? 1 : a.cost;
      units.food += TYPICAL_PRICES.meal[level];
    } else units.entries += TYPICAL_PRICES.entry[a.cost];
  }
  addLeg(plan.returnLeg);

  // Whole local units: "about EUR 47.00" reads better than a precise-looking 46.80.
  const toCents = (u: number) => Math.round(u * factor) * 100;
  const lines = { entries: toCents(units.entries), food: toCents(units.food), transit: toCents(units.transit), taxi: toCents(units.taxi) };
  return {
    totalCents: COST_LINES.reduce((n, k) => n + lines[k], 0),
    lines,
    taxiRides,
    transitRides,
    scaled,
  };
}

/** The plan's estimate against the day's budget; "near" at 90% or more. */
export const planBudgetStatus = (cost: DayCost, budgetCents?: number): BudgetStatus => budgetStatus(cost.totalCents, budgetCents);

/** Estimates are whole units, so "EUR 129" rather than a precise-looking "EUR 129.00". */
export const formatEstimate = (cents: number, currency?: string) => formatMoney(cents, currency).replace(/\.00$/, '');
