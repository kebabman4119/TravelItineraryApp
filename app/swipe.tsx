/** Step 3: the swipe deck. Like / nope / must-do / undo, then "Build my day". */
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { GoogleMeterChip } from '../src/components/GoogleMeter';
import { EnrichmentNote } from '../src/components/EnrichmentNote';
import { PrimaryButton } from '../src/components/PrimaryButton';
import { SwipeCard } from '../src/components/SwipeCard';
import { SwipeDeck, SwipeHint } from '../src/components/SwipeDeck';
import { colors } from '../src/components/theme';
import type { RankedCard } from '../src/core/deck';
import { canBuild, likedIds, MIN_LIKES_TO_BUILD, mustDoIds } from '../src/core/scoring';
import type { SwipeDecision } from '../src/core/types';
import { useTrip } from '../src/state/TripContext';

export default function Swipe() {
  const trip = useTrip();
  const [command, setCommand] = useState<{ decision: SwipeDecision; nonce: number }>();
  const { settings, deck, profile, rain } = trip;

  const onSwipe = useCallback((card: RankedCard, d: SwipeDecision) => trip.swipe(card.attraction, d), [trip]);
  const press = (decision: SwipeDecision) => setCommand({ decision, nonce: Date.now() });

  if (!settings) {
    return (
      <View style={styles.center}>
        <Text style={styles.empty}>Set up your trip first.</Text>
        <PrimaryButton title="Go to setup" onPress={() => router.replace('/')} />
      </View>
    );
  }

  const likes = likedIds(profile).length;
  const mustDos = mustDoIds(profile).length;
  const ready = canBuild(profile);

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <Text style={styles.counter}>
          ♥ {likes} liked{mustDos ? ` · ★ ${mustDos} must-do` : ''} · {deck.length} left
        </Text>
        <Pressable
          onPress={() => router.push('/plan')}
          disabled={likes === 0}
          style={[styles.build, ready && styles.buildReady, likes === 0 && styles.buildDisabled]}
          accessibilityRole="button"
        >
          <Text style={[styles.buildText, ready && styles.buildTextReady]}>Build my day</Text>
        </Pressable>
      </View>
      {rain.rainExpected ? (
        <Text style={styles.rain}>☔ Rain is forecast, so indoor places are ranked higher.</Text>
      ) : null}
      {!ready ? (
        <Text style={styles.progress}>
          Like {MIN_LIKES_TO_BUILD - likes} more to build your day (or tap Build my day any time).
        </Text>
      ) : (
        <Text style={[styles.progress, { color: colors.primary }]}>Ready! Keep swiping or build your day.</Text>
      )}

      <EnrichmentNote />
      <GoogleMeterChip />
      <View style={styles.deckArea}>
        {deck.length ? (
          <SwipeDeck
            cards={deck}
            command={command}
            onSwipe={onSwipe}
            renderCard={(c) => (
              <SwipeCard
                attraction={c.attraction}
                settings={settings}
                neighborhood={trip.neighborhoodOf(c.attraction)}
                variety={c.variety}
                rainExpected={rain.rainExpected}
              />
            )}
          />
        ) : (
          <View style={styles.center}>
            <Text style={styles.empty}>That's every place open during your window.</Text>
            {likes ? <PrimaryButton title="Build my day" onPress={() => router.push('/plan')} /> : null}
          </View>
        )}
      </View>

      <SwipeHint />
      <View style={styles.actions}>
        <RoundButton label="↶" a11y="Undo" color={colors.muted} onPress={trip.undo} disabled={!profile.swipes.length} small />
        <RoundButton label="✕" a11y="Not interested" color={colors.nope} onPress={() => press('dislike')} disabled={!deck.length} />
        <RoundButton label="★" a11y="Must do" color={colors.star} onPress={() => press('superlike')} disabled={!deck.length} small />
        <RoundButton label="♥" a11y="Interested" color={colors.like} onPress={() => press('like')} disabled={!deck.length} />
      </View>
    </View>
  );
}

function RoundButton(props: {
  label: string;
  a11y: string;
  color: string;
  onPress: () => void;
  disabled?: boolean;
  small?: boolean;
}) {
  const size = props.small ? 48 : 64;
  return (
    <Pressable
      onPress={props.onPress}
      disabled={props.disabled}
      accessibilityRole="button"
      accessibilityLabel={props.a11y}
      style={[
        styles.round,
        { width: size, height: size, borderRadius: size / 2, borderColor: props.color },
        props.disabled && { opacity: 0.35 },
      ]}
    >
      <Text style={{ color: props.color, fontSize: props.small ? 22 : 30, fontWeight: '700' }}>{props.label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg, padding: 16, maxWidth: 520, width: '100%', alignSelf: 'center' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  counter: { color: colors.text, fontWeight: '600', flexShrink: 1 },
  build: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1.5, borderColor: colors.primary },
  buildReady: { backgroundColor: colors.primary },
  buildDisabled: { opacity: 0.35 },
  buildText: { color: colors.primary, fontWeight: '700' },
  buildTextReady: { color: colors.primaryText },
  rain: { marginTop: 8, color: colors.text, fontSize: 13 },
  progress: { marginTop: 6, color: colors.muted, fontSize: 13 },
  deckArea: { flex: 1, marginVertical: 14, minHeight: 420 },
  actions: { flexDirection: 'row', justifyContent: 'space-evenly', alignItems: 'center', marginTop: 10 },
  round: { borderWidth: 2, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  empty: { color: colors.muted, textAlign: 'center', marginBottom: 16, fontSize: 15 },
});
