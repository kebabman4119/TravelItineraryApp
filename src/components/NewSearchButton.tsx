/**
 * "New search" in the header of every screen: one tap takes you home with the city
 * search open, from anywhere in the app. Nothing is deleted; your current day stays
 * one tap away under "Continue your day".
 */
import { router, usePathname } from 'expo-router';
import { Pressable, StyleSheet, Text } from 'react-native';

import { colors, TOUCH } from './theme';
import { focusRing } from './ui';

export function NewSearchButton() {
  const pathname = usePathname();
  const go = () => {
    const params = { newSearch: String(Date.now()) };
    if (pathname === '/') router.setParams(params);
    else router.dismissTo({ pathname: '/', params });
  };
  return (
    <Pressable
      onPress={go}
      accessibilityRole="button"
      accessibilityLabel="New search: go home and pick a city"
      hitSlop={4}
      style={(state) => [styles.btn, state.pressed && { backgroundColor: colors.selectedBg }, focusRing(state)]}
    >
      <Text style={styles.glyph} accessibilityElementsHidden importantForAccessibility="no">
        ⌂
      </Text>
      <Text style={styles.text}>New search</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: TOUCH,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: colors.primary,
    marginRight: 8,
  },
  glyph: { color: colors.primary, fontSize: 18, fontWeight: '700', marginRight: 6, lineHeight: 20 },
  text: { color: colors.primary, fontSize: 14, fontWeight: '700' },
});
