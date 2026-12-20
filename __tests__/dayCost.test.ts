import { currencyForCountry, estimateDayCost, formatEstimate, legKind, planBudgetStatus } from '../src/core/dayCost';
import type { Attraction, Itinerary, RouteLeg } from '../src/core/types';

const walk = { mode: 'walk', distanceMeters: 500 } as RouteLeg;
const bus = { mode: 'transit', distanceMeters: 3000, ride: { vehicle: 'bus' } } as unknown as RouteLeg;
const busChange = { mode: 'transit', distanceMeters: 5000, ride: { vehicle: 'bus', change: { ride: {} } } } as unknown as RouteLeg;
const taxi = { mode: 'transit', distanceMeters: 5000 } as RouteLeg; // no real line: shown as a taxi
const shortTaxi = { mode: 'taxi', distanceMeters: 1000 } as RouteLeg;

const place = (id: string, cost: number, cat = 'museums') => ({ id, name: id, cost, categories: [cat] }) as unknown as Attraction;
const byId = new Map(
  [place('free', 0), place('museum', 2), place('tower', 3), place('lunch', 0, 'food'), place('cafe', 2, 'food')].map((a) => [a.id, a]),
);
const stop = (attractionId: string, legIn: RouteLeg, isMealStop = false) => ({ attractionId, legIn, isMealStop });
const planOf = (stops: ReturnType<typeof stop>[], returnLeg?: RouteLeg) => ({ stops, returnLeg }) as unknown as Itinerary;

it('adds entries, food, transit and taxi for one person', () => {
  const plan = planOf(
    [stop('free', walk), stop('museum', bus), stop('lunch', walk, true), stop('tower', taxi), stop('cafe', busChange)],
    shortTaxi,
  );
  const c = estimateDayCost(plan, byId, 'EUR');
  expect(c.lines.entries).toBe(6000); // 0 + 20 + 40
  expect(c.lines.food).toBe(4500); // meal stop with no price counts as $ (15) + $$ cafe (30)
  expect(c.lines.transit).toBe(900); // 1 line + 2 lines at 3 each
  expect(c.lines.taxi).toBe(2200); // 4 + 2*5 = 14, plus the 8 minimum for the 1 km ride back
  expect(c.totalCents).toBe(13600);
  expect(c.taxiRides).toBe(2);
  expect(c.transitRides).toBe(3);
  expect(c.scaled).toBe(true);
});

it('scales to local currencies and falls back to dollar-level prices when unknown', () => {
  const plan = planOf([stop('museum', walk)]);
  expect(estimateDayCost(plan, byId, 'jpy').totalCents).toBe(240000);
  const blank = estimateDayCost(plan, byId, '');
  expect(blank.totalCents).toBe(2000);
  expect(blank.scaled).toBe(false);
  expect(estimateDayCost(plan, byId, 'XYZ').scaled).toBe(false);
});

it('a walking day of free places costs nothing', () => {
  expect(estimateDayCost(planOf([stop('free', walk)]), byId, 'USD').totalCents).toBe(0);
});

it('warns when the plan goes over the budget', () => {
  const c = estimateDayCost(planOf([stop('tower', taxi)]), byId, 'USD'); // 40 + 14
  expect(planBudgetStatus(c, 5000)).toMatchObject({ state: 'over', remaining: -400 });
  expect(planBudgetStatus(c, 5600).state).toBe('near');
  expect(planBudgetStatus(c, 10000).state).toBe('ok');
  expect(planBudgetStatus(c, undefined).state).toBe('none');
});

it('knows legs and countries', () => {
  expect([walk, bus, taxi, shortTaxi].map(legKind)).toEqual(['walk', 'transit', 'taxi', 'taxi']);
  expect(currencyForCountry('Canada')).toBe('CAD');
  expect(currencyForCountry(' portugal ')).toBe('EUR');
  expect(currencyForCountry('Atlantis')).toBeUndefined();
});

it('shows estimates in whole units', () => {
  expect(formatEstimate(12900, 'EUR')).toBe('EUR 129');
  expect(formatEstimate(240000, 'JPY')).toBe('JPY 2,400');
});
