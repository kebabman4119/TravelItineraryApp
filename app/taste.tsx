/** Step 3 of planning (optional): quick taste setup with 3-5 interest chips. Live mode uses it too. */
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../src/components/Text';

import { Icon } from '../src/components/Icon';
import { PrimaryButton } from '../src/components/PrimaryButton';
import { Button, focusRing, PageTitle, Screen } from '../src/components/ui';
import { CATEGORY_STYLE, colors, radius } from '../src/components/theme';
import { CATEGORIES, type Category } from '../src/core/types';
import { useTrip } from '../src/state/TripContext';
import { StepProgress } from '../src/components/StepProgress';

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
          <PrimaryButton title="Start swiping" icon="arrow-right" onPress={() => go(picked)} disabled={picked.length === 0} />
          <Button title="Skip, show me everything" variant="soft" onPress={() => go([])} style={{ marginTop: 8 }} />
        </>
      }
    >
      {trip.settings?.mode !== 'live' ? <StepProgress step={4} /> : null}
      <PageTitle sub="Pick 3 to 5 so the first cards fit you.">
        What are you into?
      </PageTitle>
      <View style={styles.grid}>
        {CATEGORIES.map((c) => (
          <InterestTile
            key={c}
            category={c}
            on={picked.includes(c)}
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

/** One interest: its icon on a tinted disc and its name. A checkbox for screen readers. */
function InterestTile({ category, on, disabled, onPress }: { category: Category; on: boolean; disabled: boolean; onPress: () => void }) {
  const st = CATEGORY_STYLE[category];
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="checkbox"
      accessibilityLabel={st.label}
      accessibilityState={{ checked: on, disabled }}
      style={(state) => [styles.tile, on && styles.tileOn, disabled && { opacity: 0.45 }, state.pressed && { transform: [{ scale: 0.97 }] }, focusRing(state)]}
    >
      <View style={[styles.disc, { backgroundColor: on ? 'rgba(255,255,255,0.2)' : st.color + '1F' }]}>
        <Icon name={st.icon} size={20} color={on ? '#fff' : st.color} />
      </View>
      <Text style={[styles.tileText, on && { color: colors.primaryText }]} numberOfLines={2}>
        {st.label}
      </Text>
      {on ? <Icon name="check" size={16} color="#fff" strokeWidth={3} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  tile: {
    width: '48.5%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 60,
    paddingHorizontal: 10,
    marginBottom: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  tileOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  disc: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  tileText: { flex: 1, fontSize: 15, fontWeight: '600', color: colors.text },
  count: { color: colors.muted, fontSize: 14, marginTop: 4 },
});
