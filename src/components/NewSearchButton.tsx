/**
 * "New search" in the header of every screen: one tap takes you home with the city
 * search open, from anywhere in the app. Nothing is deleted; your current day stays
 * one tap away under "Continue your day".
 */
import { router, usePathname } from 'expo-router';
import { Pressable, StyleSheet } from 'react-native';
import { Text } from './Text';

import { Icon } from './Icon';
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
      style={(state) => [styles.btn, state.pressed && { opacity: 0.75 }, focusRing(state)]}
    >
      <Icon name="search" size={16} color={colors.primary} style={{ marginRight: 6 }} />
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
    backgroundColor: colors.selectedBg,
    marginRight: 8,
  },
  text: { color: colors.primary, fontSize: 14, fontWeight: '700' },
});
