import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import CityFeed from '../app/city/[id]';
import Compose from '../app/compose';
import { createLocalStore } from '../src/social/localStore';
import { SocialProvider } from '../src/social/SocialContext';
import type { FeedStore } from '../src/social/types';

let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    router: { push: jest.fn(), back: jest.fn() },
    useLocalSearchParams: () => mockParams,
    useFocusEffect: (fn: () => void) => useEffect(fn, [fn]),
    Stack: { Screen: () => null },
  };
});

const flush = () => act(async () => new Promise<void>((r) => setTimeout(r, 0)));

async function setup(store: FeedStore, ui: React.ReactNode) {
  await AsyncStorage.setItem('wayside-local:v1:profile', JSON.stringify({ id: 'me', name: 'Hana' }));
  await render(<SocialProvider store={store}>{ui}</SocialProvider>);
  for (let i = 0; i < 5; i++) await flush();
}

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  (global as { fetch: unknown }).fetch = jest.fn(() => Promise.reject(new Error('offline')));
});

it('shows a city feed, marks helpful, and hides a reported post', async () => {
  const store = createLocalStore();
  await store.add({ cityId: 'lisbon', placeName: 'Miradouro da Graça', kind: 'happening', text: 'Free guitar set at the viewpoint', endsAt: new Date(Date.now() + 3600_000).toISOString(), author: { id: 'amy', name: 'Amy' } });
  await store.add({ cityId: 'lisbon', placeName: 'Time Out Market', kind: 'review', text: 'Busy at lunch but the custard tarts are worth it.', rating: 4, author: { id: 'bo', name: 'Bo' } });
  mockParams = { id: 'lisbon' };
  await setup(store, <CityFeed />);

  expect(screen.getByText('Free guitar set at the viewpoint')).toBeTruthy();
  expect(screen.getByText('Places people are talking about')).toBeTruthy();

  await fireEvent.press(screen.getAllByLabelText(/^Helpful, 0/)[0]);
  await flush();
  expect(screen.getByLabelText('Helpful, 1 person')).toBeTruthy();

  await fireEvent.press(screen.getByRole('radio', { name: 'Happening now' }));
  await flush();
  expect(screen.queryByText(/custard tarts/)).toBeNull();
  await fireEvent.press(screen.getByRole('radio', { name: 'Latest' }));

  await fireEvent.press(screen.getAllByLabelText('Report post')[0]);
  await fireEvent.press(screen.getByRole('button', { name: 'Report' }));
  for (let i = 0; i < 3; i++) await flush();
  expect(screen.getAllByLabelText('Report post')).toHaveLength(1);

  await fireEvent.press(screen.getByText(/Post from/));
  expect(router.push).toHaveBeenCalledWith({ pathname: '/compose', params: { cityId: 'lisbon' } });
});

it('writes a review about a place from the city list', async () => {
  const store = createLocalStore();
  mockParams = { cityId: 'lisbon' };
  await setup(store, <Compose />);
  await screen.findByText('Post');

  await fireEvent.press(screen.getByText('Post'));
  await flush();
  expect(await screen.findByText(/Say which place this is about/)).toBeTruthy();

  await fireEvent.changeText(screen.getByLabelText('Search places'), 'belem tow');
  await flush();
  await fireEvent.press(screen.getByText(/Belém Tower/));
  await fireEvent.press(screen.getByLabelText('4 stars'));
  await fireEvent.changeText(screen.getByLabelText('Your review'), 'Go right at opening, the line gets long.');
  await fireEvent.press(screen.getByText('Post'));
  for (let i = 0; i < 3; i++) await flush();

  expect(router.back).toHaveBeenCalled();
  const [p] = await store.listCity('lisbon');
  expect(p).toMatchObject({ kind: 'review', rating: 4, placeName: 'Belém Tower', author: { id: 'me', name: 'Hana' } });
  expect(p.placeId).toMatch(/^lisbon:/);
});
