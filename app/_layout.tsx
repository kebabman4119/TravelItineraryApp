import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { ExtrasProvider } from '../src/state/ExtrasContext';
import { TripProvider } from '../src/state/TripContext';

export default function RootLayout() {
  return (
    <TripProvider>
      <ExtrasProvider>
      <StatusBar style="dark" />
      <Stack>
        <Stack.Screen name="index" options={{ title: 'Plan your free time' }} />
        <Stack.Screen name="taste" options={{ title: 'Your interests' }} />
        <Stack.Screen name="swipe" options={{ title: 'Swipe' }} />
        <Stack.Screen name="plan" options={{ title: 'Your day' }} />
        <Stack.Screen name="budget" options={{ title: 'Budget and expenses' }} />
        <Stack.Screen name="reservations" options={{ title: 'Reservations' }} />
      </Stack>
      </ExtrasProvider>
    </TripProvider>
  );
}
