/**
 * Photo-first pieces for the Postcard look: a full-bleed photo that fades into
 * the paper background (with a slow drift), and a floating top bar whose
 * buttons read on a photo and on paper alike, so "New search" stays visible.
 */
import { router } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { useContext, useEffect, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, Image, Linking, Platform, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { Icon } from './Icon';
import { NewSearchButton } from './NewSearchButton';
import { Text } from './Text';
import { colors, space, TOUCH } from './theme';
import { focusRing } from './ui';

const useNative = Platform.OS !== 'web';

/** Safe-area insets, or zero where no provider is mounted (as in tests). */
export function useInsets(): { top: number; bottom: number } {
  return useContext(SafeAreaInsetsContext) ?? { top: 0, bottom: 0 };
}

/** True when the person asked their device for less motion. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled?.()
      .then((r) => alive && setReduced(!!r))
      .catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', (r: boolean) => setReduced(!!r));
    return () => {
      alive = false;
      sub?.remove?.();
    };
  }, []);
  return reduced;
}

/** The top bar floats over the page: back on the left (when there is somewhere to go back to), New search on the right. */
export function FloatingBar({ back }: { back?: boolean }) {
  const insets = useInsets();
  return (
    <View style={[styles.bar, { top: insets.top + 6 }]} pointerEvents="box-none">
      {back ? (
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.navigate('/swipe'))}
          accessibilityRole="button"
          accessibilityLabel="Back"
          hitSlop={4}
          style={(state) => [styles.glass, styles.round, state.pressed && { opacity: 0.75 }, focusRing(state)]}
        >
          <Icon name="arrow-left" size={20} color="#fff" />
        </Pressable>
      ) : (
        <View />
      )}
      <NewSearchButton glass />
    </View>
  );
}

interface HeroProps {
  uri?: string;
  /** Shown small in a corner, linking to the photo's page (author and license). */
  credit?: string;
  page?: string;
  height: number;
  /** What the photo shows, for screen readers. */
  label: string;
  children?: ReactNode;
}

/**
 * A photo across the full width, bleeding into the page's top padding, fading into the paper
 * at the bottom. Drifts slowly (a gentle zoom) unless reduced motion is on.
 */
export function PhotoHero({ uri, credit, page, height, label, children }: HeroProps) {
  const insets = useInsets();
  const reduced = useReducedMotion();
  const drift = useState(() => new Animated.Value(0))[0];
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [uri]);

  useEffect(() => {
    if (reduced) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(drift, { toValue: 1, duration: 16000, easing: Easing.inOut(Easing.quad), useNativeDriver: useNative }),
        Animated.timing(drift, { toValue: 0, duration: 16000, easing: Easing.inOut(Easing.quad), useNativeDriver: useNative }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [drift, reduced]);

  const h = height + insets.top;
  const scale = drift.interpolate({ inputRange: [0, 1], outputRange: [1.02, 1.1] });
  const showPhoto = !!uri && !failed;
  return (
    <View style={[styles.hero, { height: h }]}>
      {showPhoto ? (
        <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ scale }] }]}>
          <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityLabel={label} onError={() => setFailed(true)} />
        </Animated.View>
      ) : (
        <LinearGradient colors={['#E9A23B', '#C8693A', '#8F3E2A']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      )}
      <LinearGradient
        colors={['rgba(26,20,17,0.45)', 'rgba(26,20,17,0)', 'rgba(251,247,241,0)', colors.bg]}
        locations={[0, 0.32, 0.62, 1]}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      {children}
      {showPhoto && credit ? (
        <Pressable
          style={[styles.credit, { top: insets.top + 64 }]}
          disabled={!page}
          onPress={() => page && Linking.openURL(page)}
          accessibilityRole={page ? 'link' : 'text'}
          accessibilityLabel={`${credit}. Opens the photo's page.`}
          hitSlop={8}
        >
          <Text style={styles.creditText} numberOfLines={1}>
            {credit}
            {page ? ' ↗' : ''}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { position: 'absolute', left: space.lg, right: space.lg - 8, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', zIndex: 10 },
  glass: { backgroundColor: 'rgba(26,20,17,0.42)' },
  round: { width: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, alignItems: 'center', justifyContent: 'center' },
  hero: { marginHorizontal: -space.lg, marginTop: -space.lg, overflow: 'hidden', backgroundColor: colors.surface },
  credit: { position: 'absolute', right: space.lg, maxWidth: '70%', backgroundColor: 'rgba(26,20,17,0.35)', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  creditText: { color: 'rgba(255,255,255,0.9)', fontSize: 11 },
});
