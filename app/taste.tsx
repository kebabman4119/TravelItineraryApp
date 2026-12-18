/** Step 2 (optional): quick taste setup with 3-5 interest chips. */
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Chip } from '../src/components/Chip';
import { PrimaryButton } from '../src/components/PrimaryButton';
import { Screen } from '../src/components/ui';
import { CATEGORY_STYLE, colors } from '../src/components/theme';
import { CATEGORIES, type Category } from '../src/core/types';
import { useTrip } from '../src/state/TripContext';

const MAX = 5;

export default function Taste() {
  const trip = useTrip();
  const [picked, setPicked] = useState<Category[]>(trip.settings?.interests ?? []);

  const toggle = (c: Category) =>
    setPicked((p) => (p.includes(c) ? p.filter((x) => x !== c) : p.length < MAX ? [...p, c] : p));

  const go = (interests: Category[]) => {
    trip.setInterests(interests);
    router.push('/swipe');
  };

  return (
    <Screen>
      <Text style={styles.title}>What are you into?</Text>
      <Text style={styles.hint}>Pick 3 to 5 so the first cards fit you. You can skip this.</Text>
      <View style={styles.chips}>
        {CATEGORIES.map((c) => (
          <Chip
            key={c}
            label={`${CATEGORY_STYLE[c].emoji}  ${CATEGORY_STYLE[c].label}`}
            selected={picked.includes(c)}
            disabled={!picked.includes(c) && picked.length >= MAX}
            onPress={() => toggle(c)}
          />
        ))}
      </View>
      <Text style={styles.count} accessibilityLiveRegion="polite">
        {picked.length}/{MAX} selected{picked.length > 0 && picked.length < 3 ? `. Pick ${3 - picked.length} more for better first cards.` : ''}
      </Text>
      <PrimaryButton title="Start swiping" onPress={() => go(picked)} disabled={picked.length === 0} />
      <View style={{ height: 10 }} />
      <PrimaryButton title="Skip" variant="outline" onPress={() => go([])} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 26, fontWeight: '800', color: colors.text },
  hint: { color: colors.muted, marginTop: 4, marginBottom: 16 },
  chips: { flexDirection: 'row', flexWrap: 'wrap' },
  count: { color: colors.muted, marginVertical: 12 },
});
