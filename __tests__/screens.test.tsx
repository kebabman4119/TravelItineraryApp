import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen, userEvent } from '@testing-library/react-native';
import { router } from 'expo-router';

import Budget from '../app/budget';
import Setup from '../app/index';
import Reservations from '../app/reservations';
import { loadDestinationData } from '../src/data/sources';
import { ExtrasProvider, useExtras } from '../src/state/ExtrasContext';
import { TripProvider, useTrip } from '../src/state/TripContext';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), setParams: jest.fn(), dismissTo: jest.fn() },
  useLocalSearchParams: () => ({}),
  usePathname: () => '/plan',
}));
jest.mock('../src/data/sources', () => {
  const actual = jest.requireActual('../src/data/sources');
  return { ...actual, loadDestinationData: jest.fn(actual.loadDestinationData) };
});
// The live clock is pinned so the Now screen tests don't depend on the real time of day.
const liveClock = { now: { date: '2027-03-02', time: '10:05' } };
jest.mock('../src/state/useLiveClock', () => ({ useLiveClock: () => liveClock }));
jest.mock('@react-native-community/netinfo', () => ({ useNetInfo: () => ({ isConnected: true }) }));
jest.mock('react-native-webview', () => ({ WebView: () => null }));
jest.mock('../src/services/advisory', () => ({ loadAdvisory: jest.fn(() => new Promise(() => undefined)) }));

const realLoad = jest.requireActual('../src/data/sources').loadDestinationData as typeof loadDestinationData;

let extrasNow: ReturnType<typeof useExtras>;
let tripNow: ReturnType<typeof useTrip>;
function Spy() {
  extrasNow = useExtras();
  tripNow = useTrip();
  return null;
}

const wrap = (ui: React.ReactNode) => (
  <TripProvider>
    <ExtrasProvider>
      <Spy />
      {ui}
    </ExtrasProvider>
  </TripProvider>
);

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  (loadDestinationData as jest.Mock).mockImplementation(realLoad);
  (global as { fetch: unknown }).fetch = jest.fn(() => Promise.reject(new Error('offline')));
});

async function startLisbon() {
  await act(async () =>
    tripNow.startTrip({
      destinationId: 'lisbon',
      startPoint: { lat: 38.711, lng: -9.139 },
      startPointName: 'City center',
      date: '2027-03-02',
      startTime: '10:00',
      endTime: '16:00',
      groupSize: 2,
      walking: 'moderate',
      budget: 'medium',
      transport: 'walk',
      avoidFlaggedAreas: true,
      interests: [],
    }),
  );
}

describe('Budget screen', () => {
  it('saves the total budget and shows it as real text, not a placeholder', async () => {
    await render(wrap(<Budget />));
    await screen.findByText('Total budget', { exact: false }).catch(() => undefined);
    await startLisbon();
    const field = await screen.findByLabelText('Total budget');
    await fireEvent.changeText(field, '150');
    await fireEvent(field, 'blur', { nativeEvent: {} });
    expect(extrasNow.extras.budgetCents).toBe(15000);
    expect(screen.getByLabelText('Total budget').props.value).toBe('150.00');
  });

  it('adds an expense with just an amount and keeps it simple (no people or splitting)', async () => {
    await render(wrap(<Budget />));
    await startLisbon();
    await fireEvent.changeText(await screen.findByPlaceholderText('12.50'), '12.50');
    await fireEvent.changeText(screen.getByLabelText('What the expense was for'), 'Lunch');
    await fireEvent.press(screen.getByText('Add expense'));
    expect(extrasNow.extras.expenses).toHaveLength(1);
    expect(extrasNow.extras.expenses[0]).toMatchObject({ title: 'Lunch', amountCents: 1250, splitAmong: [] });
    expect(screen.queryByText('People sharing costs')).toBeNull();
    expect(screen.queryByText('Who owes whom')).toBeNull();
  });

  it('edits an expense in place, keeping its id, and cancel leaves it alone', async () => {
    await render(wrap(<Budget />));
    await startLisbon();
    await fireEvent.changeText(await screen.findByPlaceholderText('12.50'), '12.50');
    await fireEvent.changeText(screen.getByLabelText('What the expense was for'), 'Lunch');
    await fireEvent.press(screen.getByText('Add expense'));
    const id = extrasNow.extras.expenses[0].id;

    await fireEvent.press(screen.getByLabelText('Edit expense Lunch'));
    await fireEvent.changeText(screen.getByLabelText('Edit amount'), '9');
    await fireEvent.press(screen.getByText('Cancel'));
    expect(extrasNow.extras.expenses[0]).toMatchObject({ id, amountCents: 1250, title: 'Lunch' });

    await fireEvent.press(screen.getByLabelText('Edit expense Lunch'));
    expect(screen.getByLabelText('Edit amount').props.value).toBe('12.50');
    await fireEvent.changeText(screen.getByLabelText('Edit amount'), 'abc');
    await fireEvent.press(screen.getByText('Save changes'));
    expect(screen.getByText('Enter an amount greater than zero, like 12.50.')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Edit amount'), '14.20');
    await fireEvent.changeText(screen.getByLabelText('Edit what the expense was for'), 'Lunch and coffee');
    await fireEvent.press(screen.getByText('Save changes'));
    expect(extrasNow.extras.expenses).toHaveLength(1);
    expect(extrasNow.extras.expenses[0]).toMatchObject({ id, amountCents: 1420, title: 'Lunch and coffee' });
    expect(screen.getByText('Lunch and coffee')).toBeTruthy();
    expect(screen.queryByText('Save changes')).toBeNull();
  });

  it('says to set up a trip when there is none', async () => {
    await render(wrap(<Budget />));
    expect(await screen.findByText('Set up a trip first, then come back to track spending.')).toBeTruthy();
  });
});

describe('Reservations screen', () => {
  it('edits a reservation in place, keeping its id and the fields left unchanged', async () => {
    await render(wrap(<Reservations />));
    await startLisbon();
    await act(async () =>
      extrasNow.addReservation({ title: 'Dinner', time: '19:30', durationMinutes: 90, confirmation: 'AB12', notes: 'Window table' }),
    );
    const id = extrasNow.extras.reservations[0].id;

    await fireEvent.press(await screen.findByLabelText('Edit reservation Dinner'));
    const timeFields = screen.getAllByLabelText('Reservation time');
    expect(timeFields[0].props.value).toBe('19:30');
    await fireEvent.changeText(timeFields[0], '25:00');
    await fireEvent.press(screen.getByText('Save changes'));
    expect(screen.getByText('Enter the time as HH:MM, like 19:30.')).toBeTruthy();
    expect(extrasNow.extras.reservations[0].time).toBe('19:30');

    await fireEvent.changeText(screen.getAllByLabelText('Reservation time')[0], '8:15');
    await fireEvent.changeText(screen.getAllByLabelText('Reservation name')[0], 'Late dinner');
    await fireEvent.press(screen.getByText('Save changes'));
    expect(extrasNow.extras.reservations).toHaveLength(1);
    expect(extrasNow.extras.reservations[0]).toMatchObject({ id, title: 'Late dinner', time: '08:15', durationMinutes: 90, confirmation: 'AB12', notes: 'Window table' });
    expect(screen.queryByText('Save changes')).toBeNull();
    expect(screen.getByText('08:15  Late dinner')).toBeTruthy();
  });

  it('still adds a new reservation and clears the form afterwards', async () => {
    await render(wrap(<Reservations />));
    await startLisbon();
    await fireEvent.changeText(await screen.findByLabelText('Reservation name'), 'Fado show');
    await fireEvent.changeText(screen.getByLabelText('Reservation time'), '21:00');
    await fireEvent.press(screen.getByText('Add reservation'));
    expect(extrasNow.extras.reservations[0]).toMatchObject({ title: 'Fado show', time: '21:00', durationMinutes: 60 });
    expect(screen.getByLabelText('Reservation name').props.value).toBe('');
  });
});

describe('Setup screen', () => {
  it('shows an error and a retry when the city cannot be loaded, instead of loading forever', async () => {
    const user = userEvent.setup();
    await render(wrap(<Setup />));
    await user.press(await screen.findByText('Lisbon, Portugal', { exact: false }));
    // No start point is chosen for you: the main button asks for one first.
    expect(await screen.findByText('Choose a starting point')).toBeTruthy();
    await user.press(await screen.findByText('Rossio Square (center)'));
    (loadDestinationData as jest.Mock).mockRejectedValue(new Error('no signal'));
    await user.press(await screen.findByText('Next: your interests'));
    expect(await screen.findByText(/Couldn't load Lisbon: no signal/)).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
    expect(screen.getByText('Try again')).toBeTruthy();
  });

  it('offers to continue a saved trip and asks before throwing away likes', async () => {
    const user = userEvent.setup();
    await render(wrap(<Setup />));
    await startLisbon();
    for (const c of tripNow.deck.slice(0, 5)) await act(async () => tripNow.swipe(c.attraction, 'like'));
    await user.press(await screen.findByLabelText('Continue your day in Lisbon'));
    expect(router.push).toHaveBeenCalledWith('/plan');

    // The saved trip is for another date, so starting from this form is a different day.
    await user.press(await screen.findByText('Lisbon, Portugal', { exact: false }));
    await user.press(await screen.findByText('Rossio Square (center)'));
    await user.press(await screen.findByText('Next: your interests'));
    expect(await screen.findByText(/clears your 5 liked places/)).toBeTruthy();
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(tripNow.profile.swipes).toHaveLength(5);
    await user.press(screen.getByText('Yes, start over'));
    expect(router.push).toHaveBeenLastCalledWith('/taste');
    expect(tripNow.profile.swipes).toHaveLength(0);
  });
});

describe('Plan screen', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Plan = require('../app/plan').default;

  it('says there is no trip yet instead of showing an unexplained button', async () => {
    await render(wrap(<Plan />));
    expect(await screen.findByText(/No trip yet/)).toBeTruthy();
  });

  it('confirms Remove in a toast with Undo, and Undo puts the stop back', async () => {
    const user = userEvent.setup();
    await render(wrap(<Plan />));
    await startLisbon();
    for (const c of tripNow.deck.slice(0, 5)) await act(async () => tripNow.swipe(c.attraction, 'like'));
    const first = tripNow.plan!.stops[0].attractionId;
    const name = tripNow.byId.get(first)!.name;

    // A stop is one calm row; tapping it opens its options.
    expect(screen.queryByLabelText(`Remove ${name}`)).toBeNull();
    await user.press(await screen.findByLabelText(new RegExp(`^${name.replace(/[()]/g, '.')}, .*Show details and options`)));
    await user.press(await screen.findByLabelText(`Remove ${name}`));
    expect(await screen.findByText(new RegExp(`Removed ${name.replace(/[()]/g, '.')}`))).toBeTruthy();
    expect(tripNow.plan!.stops.map((s) => s.attractionId)).not.toContain(first);

    await user.press(screen.getByText('Undo'));
    expect(tripNow.plan!.stops.map((s) => s.attractionId)).toContain(first);
  });
});

describe('Caution badge', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { CautionBadge } = require('../src/components/CautionBadge');
  const props = {
    id: 'x', name: 'Alfama', character: '', cautionLevel: 'elevated', cautionReason: 'Pickpockets on trams.',
    visitorStatus: 'caution', statusSources: [{ publisher: 'Gov', title: 'Advice', url: 'https://x', accessed: '2026-12-01' }],
  };

  it('opens to show the reason and source even in the compact version used on the plan', async () => {
    const user = userEvent.setup();
    await render(<CautionBadge neighborhood={props} compact />);
    expect(screen.queryByText('Pickpockets on trams.')).toBeNull();
    await user.press(screen.getByRole('button'));
    expect(screen.getByText('Pickpockets on trams.')).toBeTruthy();
    expect(screen.getByText(/Source: Gov/)).toBeTruthy();
  });

  it('tells "checked, no warnings" apart from "never checked"', async () => {
    const user = userEvent.setup();
    const checked = { ...props, cautionLevel: 'unknown', visitorStatus: 'unknown', cautionReason: 'No warnings name this area.', statusNote: "Checked Wikivoyage. Not being mentioned doesn't mean risk-free." };
    await render(<CautionBadge neighborhood={checked} />);
    expect(screen.getByText('No area warnings found')).toBeTruthy();
    await user.press(screen.getByRole('button'));
    expect(screen.getByText(/doesn't mean risk-free/)).toBeTruthy();
    await render(<CautionBadge neighborhood={{ ...checked, statusSources: [] }} />);
    expect(screen.getByText('Caution unknown')).toBeTruthy();
  });
});

describe('New search button', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { NewSearchButton } = require('../src/components/NewSearchButton');

  it('takes you home with the city search open from any screen', async () => {
    const user = userEvent.setup();
    await render(<NewSearchButton />);
    await user.press(screen.getByRole('button', { name: /New search/ }));
    expect(router.dismissTo).toHaveBeenCalledWith({ pathname: '/', params: { newSearch: expect.any(String) } });
  });
});

describe('Setup screen: fewer choices up front', () => {
  it('keeps pace, budget, getting around and the deadline under More options, and has no safety switch', async () => {
    const user = userEvent.setup();
    await render(wrap(<Setup />));
    await user.press(await screen.findByText('Lisbon, Portugal', { exact: false }));
    expect(await screen.findByText('Until when?')).toBeTruthy();
    expect(screen.queryByText('Pace')).toBeNull();
    expect(screen.queryByText('Getting around')).toBeNull();
    expect(screen.queryByLabelText('Hard deadline')).toBeNull();
    expect(screen.queryByLabelText('Avoid flagged areas')).toBeNull();
    // The closed section still says what the defaults are.
    expect(screen.getByText('Balanced · $$ budget · Walk + transit/taxi · End back at start')).toBeTruthy();
    await user.press(screen.getByLabelText('More options'));
    expect(screen.getByText('Pace')).toBeTruthy();
    expect(screen.getByLabelText('Hard deadline')).toBeTruthy();
  });
});

describe('Now screen (live mode)', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Now = require('../app/now').default;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { LIVE_START_ID } = require('../src/core/live');

  async function startLive() {
    await act(async () =>
      tripNow.startTrip({
        destinationId: 'lisbon',
        startPoint: { lat: 38.711, lng: -9.139 },
        startPointName: 'Your location',
        date: '2027-03-02',
        startTime: '10:00',
        endTime: '15:00',
        groupSize: 1,
        walking: 'moderate',
        budget: 'medium',
        transport: 'walk',
        avoidFlaggedAreas: true,
        roundTrip: false,
        interests: [],
        mode: 'live',
      }),
    );
    for (const c of tripNow.deck.slice(0, 4)) await act(async () => tripNow.swipe(c.attraction, 'like'));
  }

  it('points to Go live when nothing is live yet', async () => {
    await render(wrap(<Now />));
    expect(await screen.findByText('Go live')).toBeTruthy();
  });

  it('leads with the current stop, then the next one, and hints at what comes after', async () => {
    const user = userEvent.setup();
    liveClock.now = { date: '2027-03-02', time: '10:05' };
    await render(wrap(<Now />));
    await startLive();
    const stops = tripNow.plan!.stops;
    expect(stops.length).toBeGreaterThanOrEqual(3);
    // Opening the screen after the start time counts as setting off.
    expect(tripNow.doneAt[LIVE_START_ID]).toBe('10:05');
    const [a, b, c] = stops.map((s) => tripNow.byId.get(s.attractionId)!.name);
    expect(await screen.findByText(a)).toBeTruthy();
    expect(screen.getByText(/^Next · /)).toBeTruthy();
    expect(screen.getByText(b)).toBeTruthy();
    expect(screen.getByText('Coming up after')).toBeTruthy();
    expect(screen.getByText(c)).toBeTruthy();

    // Once there, Done moves on to the next stop.
    const there = 10 * 60 + 5 + stops[0].legIn.durationMinutes + 1;
    liveClock.now = { date: '2027-03-02', time: `${String(Math.floor(there / 60)).padStart(2, '0')}:${String(there % 60).padStart(2, '0')}` };
    await screen.rerender(wrap(<Now key="later" />));
    expect(await screen.findByText("You're at")).toBeTruthy();
    await user.press(await screen.findByText('Done, next stop'));
    expect(tripNow.doneIds).toEqual([stops[0].attractionId]);
    expect(await screen.findByText(new RegExp(`${a.replace(/[()]/g, '.')} done`))).toBeTruthy();
  });

  it('skips a stop and re-times the rest', async () => {
    const user = userEvent.setup();
    liveClock.now = { date: '2027-03-02', time: '10:05' };
    await render(wrap(<Now />));
    await startLive();
    const third = tripNow.plan!.stops[2];
    const name = tripNow.byId.get(third.attractionId)!.name;
    await user.press(await screen.findByLabelText(`Skip ${name}`));
    expect(tripNow.plan!.stops.map((s) => s.attractionId)).not.toContain(third.attractionId);
    expect(await screen.findByText(/The rest of the day moved up/)).toBeTruthy();
  });
});
