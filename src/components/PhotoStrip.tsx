import { Image, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { useInsets } from './Hero';
import { Text } from './Text';
import { colors, fonts, space } from './theme';
import { cityPhoto } from '../data/cityPhotos';

/** Up to three photos of the day's stops; the city's own photo when the stops have none. */
export function stripPhotos(stops: ({ name: string; photoUrl?: string } | undefined)[], city: string): { uri: string; name: string }[] {
  const own = stops.filter((a): a is { name: string; photoUrl: string } => !!a?.photoUrl).slice(0, 3).map((a) => ({ uri: a.photoUrl, name: a.name }));
  if (own.length) return own;
  const c = cityPhoto(city);
  return c ? [{ uri: c.uri, name: city }] : [];
}

/** "Saturday", from YYYY-MM-DD. */
export function dayName(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
}

/** "morning", "afternoon", "evening" or "day", from the start time. */
export function dayPart(start: string): string {
  const h = Number(start.slice(0, 2));
  return h < 11 ? 'morning' : h < 16 ? 'afternoon' : h < 21 ? 'evening' : 'night';
}


/** The top of the plan: the places you picked, side by side, with the day's title over them. */
export function PhotoStrip({ photos, kicker, title }: { photos: { uri: string; name: string }[]; kicker: string; title: string }) {
  const insets = useInsets();
  const h = 210 + insets.top;
  return (
    <View style={[styles.strip, { height: h }]}>
      {photos.length ? (
        <View style={styles.stripGrid}>
          <Image source={{ uri: photos[0].uri }} style={styles.stripMain} resizeMode="cover" accessibilityLabel={photos[0].name} />
          {photos.length > 1 ? (
            <View style={styles.stripSide}>
              {photos.slice(1).map((p) => (
                <Image key={p.uri} source={{ uri: p.uri }} style={{ flex: 1 }} resizeMode="cover" accessibilityLabel={p.name} />
              ))}
            </View>
          ) : null}
        </View>
      ) : (
        <LinearGradient colors={['#E9A23B', '#C8693A', '#8F3E2A']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      )}
      <LinearGradient colors={['rgba(26,20,17,0.4)', 'rgba(26,20,17,0)', 'rgba(26,20,17,0)', 'rgba(26,20,17,0.75)']} locations={[0, 0.35, 0.5, 1]} style={StyleSheet.absoluteFill} pointerEvents="none" />
      <View style={styles.stripText}>
        <Text style={styles.stripKicker}>{kicker}</Text>
        <Text style={styles.stripTitle} accessibilityRole="header">
          {title}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  strip: { marginHorizontal: -space.lg, marginTop: -space.lg, overflow: 'hidden', backgroundColor: colors.night, justifyContent: 'flex-end' },
  stripGrid: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, flexDirection: 'row', gap: 3 },
  stripMain: { flex: 2 },
  stripSide: { flex: 1, gap: 3 },
  stripText: { paddingHorizontal: space.lg, paddingBottom: 14 },
  stripKicker: { color: 'rgba(255,255,255,0.9)', fontSize: 12, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase' },
  stripTitle: { color: '#fff', fontFamily: fonts.display, fontSize: 30, lineHeight: 34, letterSpacing: -0.6, marginTop: 2 },
});
