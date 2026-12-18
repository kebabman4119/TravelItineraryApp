/**
 * Swipeable top card using React Native's built-in PanResponder + Animated,
 * so it works in Expo Go and in the browser with no extra native modules.
 * Drag right = like, left = nope, up = super like (must-do).
 */
import { useEffect, useMemo, useRef } from 'react';
import { Animated, PanResponder, Platform, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import type { RankedCard } from '../core/deck';
import type { SwipeDecision } from '../core/types';
import { colors } from './theme';

const useNative = Platform.OS !== 'web';

interface Props {
  cards: RankedCard[];
  renderCard: (card: RankedCard) => React.ReactNode;
  onSwipe: (card: RankedCard, decision: SwipeDecision) => void;
  /** Bump to animate the top card out programmatically (button taps). */
  command?: { decision: SwipeDecision; nonce: number };
}

export function SwipeDeck({ cards, renderCard, onSwipe, command }: Props) {
  const { width } = useWindowDimensions();
  const threshold = Math.min(120, width * 0.25);
  const pos = useRef(new Animated.ValueXY()).current;
  const top = cards[0];
  const topRef = useRef(top);
  topRef.current = top;
  const busy = useRef(false);

  const flyOut = (decision: SwipeDecision) => {
    const card = topRef.current;
    if (!card || busy.current) return;
    busy.current = true;
    const to =
      decision === 'superlike' ? { x: 0, y: -900 } : { x: (decision === 'like' ? 1 : -1) * (width + 200), y: 0 };
    Animated.timing(pos, { toValue: to, duration: 220, useNativeDriver: useNative }).start(() => {
      pos.setValue({ x: 0, y: 0 });
      busy.current = false;
      onSwipe(card, decision);
    });
  };
  const flyOutRef = useRef(flyOut);
  flyOutRef.current = flyOut;

  useEffect(() => {
    if (command) flyOutRef.current(command.decision);
  }, [command]);

  const responder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 6 || Math.abs(g.dy) > 6,
        onPanResponderMove: (_, g) => pos.setValue({ x: g.dx, y: g.dy }),
        onPanResponderRelease: (_, g) => {
          if (g.dx > threshold) flyOutRef.current('like');
          else if (g.dx < -threshold) flyOutRef.current('dislike');
          else if (g.dy < -threshold) flyOutRef.current('superlike');
          else Animated.spring(pos, { toValue: { x: 0, y: 0 }, useNativeDriver: useNative, friction: 6 }).start();
        },
        onPanResponderTerminate: () =>
          Animated.spring(pos, { toValue: { x: 0, y: 0 }, useNativeDriver: useNative }).start(),
      }),
    [pos, threshold],
  );

  if (!top) return null;
  const rotate = pos.x.interpolate({ inputRange: [-width, 0, width], outputRange: ['-12deg', '0deg', '12deg'] });
  const likeOpacity = pos.x.interpolate({ inputRange: [0, threshold], outputRange: [0, 1], extrapolate: 'clamp' });
  const nopeOpacity = pos.x.interpolate({ inputRange: [-threshold, 0], outputRange: [1, 0], extrapolate: 'clamp' });
  const starOpacity = pos.y.interpolate({ inputRange: [-threshold, 0], outputRange: [1, 0], extrapolate: 'clamp' });

  return (
    <View style={styles.wrap}>
      {cards[1] ? (
        <View style={[styles.layer, styles.behind]} key={cards[1].attraction.id + '-behind'}>
          {renderCard(cards[1])}
        </View>
      ) : null}
      <Animated.View
        key={top.attraction.id}
        style={[styles.layer, { transform: [{ translateX: pos.x }, { translateY: pos.y }, { rotate }] }]}
        {...responder.panHandlers}
      >
        {renderCard(top)}
        <Animated.Text style={[styles.stamp, styles.likeStamp, { opacity: likeOpacity }]}>Interested</Animated.Text>
        <Animated.Text style={[styles.stamp, styles.nopeStamp, { opacity: nopeOpacity }]}>Skip</Animated.Text>
        <Animated.Text style={[styles.stamp, styles.starStamp, { opacity: starOpacity }]}>Must-do</Animated.Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  layer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  behind: { transform: [{ scale: 0.96 }, { translateY: 10 }], opacity: 0.9 },
  stamp: {
    position: 'absolute',
    top: 20,
    fontSize: 20,
    fontWeight: '800',
    borderWidth: 2,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 4,
    overflow: 'hidden',
    backgroundColor: 'rgba(255,255,255,0.92)',
  },
  likeStamp: { left: 16, color: colors.primary, borderColor: colors.primary },
  nopeStamp: { right: 16, color: colors.nope, borderColor: colors.nope },
  starStamp: { alignSelf: 'center', left: '32%', color: colors.star, borderColor: colors.star },
});

export const SwipeHint = () => (
  <Text style={{ textAlign: 'center', color: colors.muted, fontSize: 12 }}>
    {Platform.OS === 'web'
      ? 'Drag the card, use the buttons, or press the arrow keys (← skip, → interested, ↑ must-do, Backspace undo)'
      : 'Drag right to like, left to skip, up for a must-do'}
  </Text>
);
