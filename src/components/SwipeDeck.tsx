/**
 * Swipeable top card using React Native's built-in PanResponder + Animated,
 * so it works in Expo Go and in the browser with no extra native modules.
 * Drag right = like, left = nope, up = super like (must-do).
 */
import { useEffect, useMemo, useRef } from 'react';
import { Animated, PanResponder, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Text } from './Text';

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
  const starOpacity = pos.y.interpolate({ inputRange: [-threshold, -threshold * 0.4], outputRange: [1, 0], extrapolate: 'clamp' });

  // The next card rises to meet you as you drag the top one away.
  const pull = Animated.add(Animated.multiply(pos.x, pos.x), Animated.multiply(pos.y, pos.y)).interpolate({
    inputRange: [0, threshold * threshold],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });
  const nextScale = pull.interpolate({ inputRange: [0, 1], outputRange: [0.95, 1] });
  const nextTilt = pull.interpolate({ inputRange: [0, 1], outputRange: ['2.5deg', '0deg'] });
  const nextDrop = pull.interpolate({ inputRange: [0, 1], outputRange: [12, 0] });

  return (
    <View style={styles.wrap}>
      {cards[2] ? (
        <View style={[styles.layer, styles.behind2]} key={cards[2].attraction.id + '-behind2'} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
          {renderCard(cards[2])}
        </View>
      ) : null}
      {cards[1] ? (
        <Animated.View
          style={[styles.layer, { transform: [{ translateY: nextDrop }, { scale: nextScale }, { rotate: nextTilt }] }]}
          key={cards[1].attraction.id + '-behind'}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          aria-hidden
        >
          {renderCard(cards[1])}
        </Animated.View>
      ) : null}
      <Animated.View
        key={top.attraction.id}
        style={[styles.layer, { transform: [{ translateX: pos.x }, { translateY: pos.y }, { rotate }] }]}
        {...responder.panHandlers}
      >
        {renderCard(top)}
        <Animated.Text style={[styles.stamp, styles.likeStamp, { opacity: likeOpacity, transform: [{ rotate: '-14deg' }, { scale: likeOpacity.interpolate({ inputRange: [0, 1], outputRange: [1.4, 1] }) }] }]}>YES!</Animated.Text>
        <Animated.Text style={[styles.stamp, styles.nopeStamp, { opacity: nopeOpacity, transform: [{ rotate: '14deg' }, { scale: nopeOpacity.interpolate({ inputRange: [0, 1], outputRange: [1.4, 1] }) }] }]}>NAH</Animated.Text>
        <Animated.Text style={[styles.stamp, styles.starStamp, { opacity: starOpacity, transform: [{ rotate: '-6deg' }, { scale: starOpacity.interpolate({ inputRange: [0, 1], outputRange: [1.4, 1] }) }] }]}>MUST-DO ★</Animated.Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  layer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  behind2: { transform: [{ translateY: 20 }, { scale: 0.9 }, { rotate: '-3deg' }], opacity: 0.85 },
  // Rubber stamps that thump onto the photo as you drag.
  stamp: {
    position: 'absolute',
    top: 48,
    fontSize: 30,
    fontWeight: '800',
    letterSpacing: 2,
    borderWidth: 4,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 2,
    overflow: 'hidden',
    backgroundColor: 'rgba(26,20,17,0.25)',
  },
  likeStamp: { left: 22, color: colors.glow, borderColor: colors.glow },
  nopeStamp: { right: 22, color: '#FF9C8C', borderColor: '#FF9C8C' },
  starStamp: { alignSelf: 'center', left: '22%', top: 120, color: '#FFD166', borderColor: '#FFD166' },
});

export const SwipeHint = () => (
  <Text style={{ textAlign: 'center', color: colors.muted, fontSize: 12 }}>
    {Platform.OS === 'web'
      ? 'Drag the card, or use ← → ↑ on your keyboard'
      : 'Drag right to like, left to skip, up for a must-do.'}
  </Text>
);
