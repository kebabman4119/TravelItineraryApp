/** Step 2 (optional): quick taste setup with 3-5 interest chips. */
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Chip } from '../src/components/Chip';
import { PrimaryButton } from '../src/components/PrimaryButton';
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
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Text style={styles.title}>What are you into?</Text>
      <Text style={styles.hint}>Pick 3 to 5 so the first cards fit you. This step is optional.</Text>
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
      <Text style={styles.count}>
        {picked.length}/{MAX} selected
      </Text>
      <PrimaryButton title="Start swiping" onPress={() => go(picked)} />
      <View style={{ height: 10 }} />
      <PrimaryButton title="Skip" variant="outline" onPress={() => go([])} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, maxWidth: 640, width: '100%', alignSelf: 'center' },
  title: { fontSize: 26, fontWeight: '800', color: colors.text },
  hint: { color: colors.muted, marginTop: 4, marginBottom: 16 },
  chips: { flexDirection: 'row', flexWrap: 'wrap' },
  count: { color: colors.muted, marginVertical: 12 },
});
