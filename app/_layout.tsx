import { Stack, type ErrorBoundaryProps } from 'expo-router';
import { Text, View } from 'react-native';

import { colors } from '../src/components/theme';

import { NewSearchButton } from '../src/components/NewSearchButton';
import { PrimaryButton } from '../src/components/PrimaryButton';
import { StatusBar } from 'expo-status-bar';

import { ExtrasProvider } from '../src/state/ExtrasContext';
import { TripProvider } from '../src/state/TripContext';

/** Anything unexpected shows a plain message and a way back, instead of a blank screen. Saved data is untouched. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }} accessibilityRole="alert">
      <Text style={{ fontSize: 22, fontWeight: '800', marginBottom: 8, color: colors.text }} accessibilityRole="header">
        Something went wrong
      </Text>
      <Text style={{ color: colors.muted, textAlign: 'center', marginBottom: 16, fontSize: 15, maxWidth: 420 }}>
        Your saved trip and cities are safe on this device. {error?.message ?? ''}
      </Text>
      <PrimaryButton title="Try again" onPress={retry} />
    </View>
  );
}

export default function RootLayout() {
  return (
    <TripProvider>
      <ExtrasProvider>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerTintColor: colors.text,
          headerTitleStyle: { fontWeight: '700', fontSize: 17 },
          headerBackButtonDisplayMode: 'minimal',
          contentStyle: { backgroundColor: colors.bg },
          headerRight: () => <NewSearchButton />,
        }}
      >
        <Stack.Screen name="index" options={{ title: 'Plan your free time' }} />
        <Stack.Screen name="taste" options={{ title: 'Interests' }} />
        <Stack.Screen name="swipe" options={{ title: 'Pick places' }} />
        <Stack.Screen name="plan" options={{ title: 'Your day' }} />
        <Stack.Screen name="google" options={{ title: 'Google Places photos' }} />
        <Stack.Screen name="budget" options={{ title: 'Budget and expenses' }} />
        <Stack.Screen name="reservations" options={{ title: 'Reservations' }} />
      </Stack>
      </ExtrasProvider>
    </TripProvider>
  );
}
