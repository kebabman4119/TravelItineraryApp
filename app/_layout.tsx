import { Stack, type ErrorBoundaryProps } from 'expo-router';
import { View } from 'react-native';
import { Text } from '../src/components/Text';

import { useFonts } from 'expo-font';

import { colors, fonts } from '../src/components/theme';

import { NewSearchButton } from '../src/components/NewSearchButton';
import { PrimaryButton } from '../src/components/PrimaryButton';
import { StatusBar } from 'expo-status-bar';

import { ExtrasProvider } from '../src/state/ExtrasContext';
import { TripProvider } from '../src/state/TripContext';

/** Anything unexpected shows a plain message and a way back, instead of a blank screen. Saved data is untouched. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }} accessibilityRole="alert">
      <Text style={{ fontSize: 24, fontFamily: fonts.display, marginBottom: 8, color: colors.text }} accessibilityRole="header">
        Something went wrong
      </Text>
      <Text style={{ color: colors.muted, textAlign: 'center', marginBottom: 16, fontSize: 15, maxWidth: 420 }}>
        Your saved trip and cities are safe on this device. {error?.message ?? ''}
      </Text>
      <PrimaryButton title="Try again" onPress={retry} />
    </View>
  );
}

const FONT_FILES = {
  [fonts.display]: require('@expo-google-fonts/fraunces/600SemiBold/Fraunces_600SemiBold.ttf'),
  [fonts.displayBold]: require('@expo-google-fonts/fraunces/700Bold/Fraunces_700Bold.ttf'),
  [fonts.displayItalic]: require('@expo-google-fonts/fraunces/400Regular_Italic/Fraunces_400Regular_Italic.ttf'),
  [fonts.regular]: require('@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf'),
  [fonts.medium]: require('@expo-google-fonts/inter/500Medium/Inter_500Medium.ttf'),
  [fonts.semibold]: require('@expo-google-fonts/inter/600SemiBold/Inter_600SemiBold.ttf'),
  [fonts.bold]: require('@expo-google-fonts/inter/700Bold/Inter_700Bold.ttf'),
};

export default function RootLayout() {
  // Wait for the brand fonts (they ship with the app, so this is a blink). If they fail, the system font is used.
  const [fontsLoaded, fontError] = useFonts(FONT_FILES);
  if (!fontsLoaded && !fontError) return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
  return (
    <TripProvider>
      <ExtrasProvider>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerTintColor: colors.text,
          headerStyle: { backgroundColor: colors.bg },
          headerShadowVisible: false,
          headerTitleStyle: { fontFamily: fonts.display, fontSize: 19, color: colors.text },
          headerBackButtonDisplayMode: 'minimal',
          contentStyle: { backgroundColor: colors.bg },
          headerRight: () => <NewSearchButton />,
        }}
      >
        {/* Home and the plan open on a photo, with their own floating bar (FloatingBar) instead of a header. */}
        <Stack.Screen name="index" options={{ title: 'Plan your free time', headerShown: false }} />
        <Stack.Screen name="taste" options={{ title: 'Interests' }} />
        <Stack.Screen name="swipe" options={{ title: 'Pick places' }} />
        <Stack.Screen name="go" options={{ title: 'Live' }} />
        <Stack.Screen name="now" options={{ title: 'Now' }} />
        <Stack.Screen name="plan" options={{ title: 'Your day', headerShown: false }} />
        <Stack.Screen name="google" options={{ title: 'Google Places photos' }} />
        <Stack.Screen name="budget" options={{ title: 'Budget and expenses' }} />
        <Stack.Screen name="reservations" options={{ title: 'Reservations' }} />
        {/* A day someone shared by link: read-only, opens with no trip and no sign-in. */}
        <Stack.Screen name="shared" options={{ title: 'A shared day', headerShown: false }} />
      </Stack>
      </ExtrasProvider>
    </TripProvider>
  );
}
