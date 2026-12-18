import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { likedIds } from '../src/core/scoring';
import type { TripSettings } from '../src/core/types';
import { ExtrasProvider } from '../src/state/ExtrasContext';
import { TripProvider, useTrip } from '../src/state/TripContext';

// Seed cities load from the app bundle; anything that needs the network (forecast, photos) fails quietly.
beforeEach(async () => {
  await AsyncStorage.clear();
  (global as { fetch: unknown }).fetch = jest.fn(() => Promise.reject(new Error('offline')));
});

const SETTINGS: TripSettings = {
  destinationId: 'lisbon',
  startPoint: { lat: 38.711, lng: -9.139 },
  startPointName: 'City center',
  date: '2027-03-02',
  startTime: '10:00',
  endTime: '16:00',
  groupSize: 2,
  walking: 'lots',
  budget: 'medium',
  transport: 'walk',
  avoidFlaggedAreas: true,
  interests: ['food'],
};

type Trip = ReturnType<typeof useTrip>;
let current: Trip;
function Probe() {
  current = useTrip();
  return <Text>{current.ready ? 'ready' : 'loading'}</Text>;
}

async function mount() {
  await render(
    <TripProvider>
      <ExtrasProvider>
        <Probe />
      </ExtrasProvider>
    </TripProvider>,
  );
  await screen.findByText('ready');
}

async function likeFive() {
  const cards = current.deck.slice(0, 5);
  for (const c of cards) {
    await act(async () => current.swipe(c.attraction, 'like'));
  }
  return cards.map((c) => c.attraction.id);
}

describe('trip state', () => {
  it('keeps likes and edits when the same trip is started again', async () => {
    await mount();
    await act(async () => current.startTrip(SETTINGS));
    const liked = await likeFive();
    expect(likedIds(current.profile)).toHaveLength(5);
    await act(async () => current.removeStop(liked[0]));

    await act(async () => current.startTrip({ ...SETTINGS, groupSize: 3 }));

    expect(current.settings?.groupSize).toBe(3);
    expect(likedIds(current.profile).sort()).toEqual([...liked].sort());
    expect(current.removedIds).toContain(liked[0]);
  });

  it('starts a fresh deck when the day is different', async () => {
    await mount();
    await act(async () => current.startTrip(SETTINGS));
    await likeFive();
    await act(async () => current.startTrip({ ...SETTINGS, startTime: '11:00' }));
    expect(current.profile.swipes).toHaveLength(0);
    expect(current.removedIds).toHaveLength(0);
  });

  it('rejects, and keeps the previous trip, when the city cannot be loaded', async () => {
    await mount();
    await act(async () => current.startTrip(SETTINGS));
    await expect(act(async () => current.startTrip({ ...SETTINGS, destinationId: 'nowhere' }))).rejects.toThrow();
    expect(current.settings?.destinationId).toBe('lisbon');
  });

  it('builds the plan once and shares it', async () => {
    await mount();
    expect(current.plan).toBeUndefined();
    await act(async () => current.startTrip(SETTINGS));
    await likeFive();
    expect(current.plan?.stops.length).toBeGreaterThan(0);
  });

  it('undoes the last plan edit', async () => {
    await mount();
    await act(async () => current.startTrip(SETTINGS));
    const liked = await likeFive();
    const first = current.plan!.stops[0].attractionId;
    expect(liked).toContain(first);
    await act(async () => current.removeStop(first));
    expect(current.plan!.stops.map((s) => s.attractionId)).not.toContain(first);
    let undone = false;
    await act(async () => {
      undone = current.undoEdit();
    });
    expect(undone).toBe(true);
    expect(current.plan!.stops.map((s) => s.attractionId)).toContain(first);
    await act(async () => {
      undone = current.undoEdit();
    });
    expect(undone).toBe(false);
  });
});
