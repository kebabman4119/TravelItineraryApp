/** Step 3: the swipe deck. Like / nope / must-do / undo, then "Build my day". */
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Animated, Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Text } from '../src/components/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GoogleMeterChip } from '../src/components/GoogleMeter';
import { StepProgress } from '../src/components/StepProgress';
import { EnrichmentNote } from '../src/components/EnrichmentNote';
import { PrimaryButton } from '../src/components/PrimaryButton';
import { SwipeCard } from '../src/components/SwipeCard';
import { SwipeDeck, SwipeHint } from '../src/components/SwipeDeck';
import { Icon, type IconName } from '../src/components/Icon';
import { colors, fonts, shadow, space } from '../src/components/theme';
import { focusRing } from '../src/components/ui';
import type { RankedCard } from '../src/core/deck';
import { canBuild, likedIds, MIN_LIKES_TO_BUILD, mustDoIds } from '../src/core/scoring';
import type { SwipeDecision } from '../src/core/types';
import { useTrip } from '../src/state/TripContext';

export default function Swipe() {
  const trip = useTrip();
  const [command, setCommand] = useState<{ decision: SwipeDecision; nonce: number }>();
  const { settings, deck, profile, rain } = trip;

  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const compact = height < 720;
  const onSwipe = useCallback((card: RankedCard, d: SwipeDecision) => trip.swipe(card.attraction, d), [trip]);
  const press = useCallback((decision: SwipeDecision) => setCommand({ decision, nonce: Date.now() }), []);
  const { undo } = trip;
  const canUndo = profile.swipes.length > 0;

  // Keyboard on the web: arrows to swipe, Backspace to undo.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'ArrowRight') press('like');
      else if (e.key === 'ArrowLeft') press('dislike');
      else if (e.key === 'ArrowUp') press('superlike');
      else if (e.key === 'Backspace' || e.key.toLowerCase() === 'z') {
        if (canUndo) undo();
      } else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [press, undo, canUndo]);

  if (!trip.ready) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }

  if (!settings) {
    return (
      <View style={styles.center}>
        <Text style={styles.empty}>Set up your trip first, then swipe through places to visit.</Text>
        <PrimaryButton title="Go to setup" onPress={() => router.replace('/')} />
      </View>
    );
  }

  const likes = likedIds(profile).length;
  const mustDos = mustDoIds(profile).length;
  const ready = canBuild(profile);
  // Live mode skips the planner and goes straight to what to do now.
  const live = settings.mode === 'live';
  const buildTarget = live ? '/now' : '/plan';
  const buildLabel = live ? 'Start now' : 'Build my day';

  return (
    <View style={[styles.screen, { paddingBottom: Math.max(insets.bottom, space.lg) }]}>
      {live ? null : <StepProgress step={4} compact />}
      <View style={styles.header}>
        <View style={{ flexShrink: 1 }}>
          <View style={styles.counterRow}>
            <Icon name="heart" size={16} color={colors.primary} fill={likes ? colors.primary : undefined} />
            <Text style={styles.counter}>
              {likes} liked{mustDos ? ` · ${mustDos} must-do` : ''}
              <Text style={styles.counterSub}> · {deck.length} left</Text>
            </Text>
          </View>
          <Segments filled={likes} total={MIN_LIKES_TO_BUILD} />
        </View>
        <Pressable
          onPress={() => router.push(buildTarget)}
          disabled={likes === 0}
          style={(state) => [styles.build, ready && styles.buildReady, likes === 0 && styles.buildDisabled, focusRing(state)]}
          accessibilityRole="button"
        >
          <Text style={[styles.buildText, ready && styles.buildTextReady]}>{buildLabel}</Text>
          <Icon name="arrow-right" size={16} color={ready ? colors.primaryText : colors.primary} style={{ marginLeft: 6 }} />
        </Pressable>
      </View>
      {rain.rainExpected ? (
        <Text style={styles.rain}>Rain is forecast, so indoor places are ranked higher.</Text>
      ) : null}
      {!ready ? (
        <Text style={styles.progress}>
          {likes === 0 ? `Like ${MIN_LIKES_TO_BUILD} places for a full day.` : `${MIN_LIKES_TO_BUILD - likes} more for a full day, or build it now.`}
        </Text>
      ) : (
        <Text style={[styles.progress, { color: colors.primary }]}>That’s a full day. Keep going or build it.</Text>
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
            <Text style={styles.emptyTitle}>You’ve seen them all</Text>
            <Text style={styles.empty}>That’s every place open during your time window.</Text>
            {likes ? (
              <PrimaryButton title={buildLabel} onPress={() => router.push(buildTarget)} />
            ) : (
              <PrimaryButton title="Change the time window" variant="outline" onPress={() => router.navigate('/start')} />
            )}
          </View>
        )}
      </View>

      {compact ? null : <SwipeHint />}
      <View style={styles.actions}>
        <RoundButton icon="undo-2" a11y="Undo" caption="Undo" color={colors.muted} onPress={trip.undo} disabled={!canUndo} small compact={compact} />
        <RoundButton icon="x" a11y="Skip" caption="Skip" color={colors.nope} onPress={() => press('dislike')} disabled={!deck.length} compact={compact} />
        <RoundButton icon="star" a11y="Must-do" caption="Must-do" color={colors.star} onPress={() => press('superlike')} disabled={!deck.length} small compact={compact} />
        <RoundButton icon="heart" a11y="Like" caption="Like" color={colors.primary} onPress={() => press('like')} disabled={!deck.length} compact={compact} filled />
      </View>
    </View>
  );
}

/** Five little bars that fill (with a bounce) as you like places: how close you are to a full day. */
function Segments({ filled, total }: { filled: number; total: number }) {
  return (
    <View style={styles.segments} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {Array.from({ length: total }, (_, i) => (
        <Segment key={i} on={i < filled} />
      ))}
    </View>
  );
}

function Segment({ on }: { on: boolean }) {
  const v = useState(() => new Animated.Value(on ? 1 : 0))[0];
  useEffect(() => {
    Animated.spring(v, { toValue: on ? 1 : 0, friction: 4, tension: 160, useNativeDriver: Platform.OS !== 'web' }).start();
  }, [on, v]);
  return (
    <View style={styles.seg}>
      <Animated.View style={[styles.segFill, { opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp' }), transform: [{ scaleY: v.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }, { scaleX: v }] }]} />
    </View>
  );
}

/** A round swipe action with a word under it, so the symbol never has to be guessed. */
function RoundButton(props: {
  icon: IconName;
  /** The main action: a solid circle. */
  filled?: boolean;
  a11y: string;
  caption: string;
  color: string;
  onPress: () => void;
  disabled?: boolean;
  small?: boolean;
  compact?: boolean;
}) {
  const size = props.small ? 48 : props.compact ? 56 : 64;
  return (
    <Pressable
      onPress={props.onPress}
      disabled={props.disabled}
      accessibilityRole="button"
      accessibilityLabel={props.a11y}
      style={(state) => [styles.roundWrap, props.disabled && { opacity: 0.4 }, focusRing(state)]}
    >
      {(state) => (
        <>
          <View
            style={[
              styles.round,
              { width: size, height: size, borderRadius: size / 2 },
              props.filled && { backgroundColor: props.color, borderColor: props.color },
              state.pressed && { transform: [{ scale: 0.92 }] },
              state.pressed && !props.filled && { backgroundColor: colors.surface },
            ]}
          >
            <Icon
              name={props.icon}
              size={props.small ? 22 : 30}
              color={props.filled ? '#fff' : props.color}
              strokeWidth={2.4}
              fill={props.filled ? '#fff' : props.icon === 'star' ? props.color : undefined}
            />
          </View>
          {props.compact ? null : <Text style={styles.roundCaption}>{props.caption}</Text>}
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: 16, paddingTop: 12, maxWidth: 520, width: '100%', alignSelf: 'center' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  counterRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  counter: { color: colors.text, fontWeight: '700', fontSize: 16, flexShrink: 1 },
  segments: { flexDirection: 'row', gap: 5, marginTop: 8 },
  seg: { width: 26, height: 6, borderRadius: 3, backgroundColor: colors.border, overflow: 'hidden' },
  segFill: { flex: 1, borderRadius: 3, backgroundColor: colors.primary },
  counterSub: { color: colors.muted, fontWeight: '400' },
  build: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, minHeight: 44, justifyContent: 'center', borderRadius: 999, borderWidth: 1.5, borderColor: colors.primary },
  buildReady: { backgroundColor: colors.primary },
  buildDisabled: { opacity: 0.35 },
  buildText: { color: colors.primary, fontWeight: '700' },
  buildTextReady: { color: colors.primaryText },
  rain: { marginTop: 4, color: colors.text, fontSize: 13 },
  progress: { marginTop: 6, color: colors.muted, fontSize: 13 },
  deckArea: { flex: 1, marginVertical: 12, minHeight: 0 },
  actions: { flexDirection: 'row', justifyContent: 'space-evenly', alignItems: 'flex-end', marginTop: 6 },
  roundWrap: { alignItems: 'center', borderRadius: 12, padding: 2 },
  round: { borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card, ...shadow.card },
  roundCaption: { marginTop: 4, fontSize: 12, fontWeight: '600', color: colors.muted },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  empty: { color: colors.muted, textAlign: 'center', marginBottom: 16, fontSize: 15 },
  emptyTitle: { color: colors.text, fontSize: 24, fontFamily: fonts.display, marginBottom: 6, textAlign: 'center' },
});
