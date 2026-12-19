/** Step 2 (optional): quick taste setup with 3-5 interest chips. */
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Chip } from '../src/components/Chip';
import { PrimaryButton } from '../src/components/PrimaryButton';
import { Button, PageTitle, Screen } from '../src/components/ui';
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
    <Screen
      footer={
        <>
          <PrimaryButton title="Start swiping" onPress={() => go(picked)} disabled={picked.length === 0} />
          <Button title="Skip, show me everything" variant="soft" onPress={() => go([])} style={{ marginTop: 8 }} />
        </>
      }
    >
      <PageTitle step="Step 2 of 3 · Your taste" sub="Pick 3 to 5 so the first cards fit you.">
        What are you into?
      </PageTitle>
      <View style={styles.chips}>
        {CATEGORIES.map((c) => (
          <Chip
            key={c}
            label={`${CATEGORY_STYLE[c].emoji}  ${CATEGORY_STYLE[c].label}`}
            role="checkbox"
            selected={picked.includes(c)}
            disabled={!picked.includes(c) && picked.length >= MAX}
            onPress={() => toggle(c)}
          />
        ))}
      </View>
      <Text style={styles.count} accessibilityLiveRegion="polite">
        {picked.length}/{MAX} selected
        {picked.length > 0 && picked.length < 3 ? `. Pick ${3 - picked.length} more for better first cards.` : ''}
        {picked.length >= MAX ? '. That’s the most. Tap one to remove it.' : ''}
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap' },
  count: { color: colors.muted, fontSize: 14, marginTop: 4 },
});
