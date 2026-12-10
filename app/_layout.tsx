import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { TripProvider } from '../src/state/TripContext';

export default function RootLayout() {
  return (
    <TripProvider>
      <StatusBar style="dark" />
      <Stack>
        <Stack.Screen name="index" options={{ title: 'Plan your free time' }} />
        <Stack.Screen name="taste" options={{ title: 'Your interests' }} />
        <Stack.Screen name="swipe" options={{ title: 'Swipe' }} />
        <Stack.Screen name="plan" options={{ title: 'Your day' }} />
      </Stack>
    </TripProvider>
  );
}
