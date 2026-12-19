/** One place: what it is (from the city data), its average stars, and every post about it. */
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Image, StyleSheet, View } from 'react-native';

import { Text } from '../src/components/Text';
import { colors, fonts, radius, space } from '../src/components/theme';
import { Notice } from '../src/components/ui';
import { arrangeFeed, matchesPlace, summarizePlaces, type SortMode } from '../src/social/feed';
import { EmptyFeed, PostBar, SortSwitch, useNow } from '../src/social/components/FeedScaffold';
import { PostCard } from '../src/social/components/PostCard';
import { Stars } from '../src/social/components/Stars';
import { useCityFeed, useCityPlaces } from '../src/social/hooks';
import { useSocial } from '../src/social/SocialContext';

export default function Place() {
  const { cityId, placeId, name } = useLocalSearchParams<{ cityId: string; placeId: string; name?: string }>();
  const { me } = useSocial();
  const { places } = useCityPlaces(cityId);
  const feed = useCityFeed(cityId);
  const [mode, setMode] = useState<SortMode>('latest');
  const now = useNow();
  const { reload } = feed;
  useFocusEffect(useCallback(() => void reload(), [reload]));

  const place = places.find((a) => a.id === placeId);
  const mine = useMemo(() => feed.posts.filter((p) => matchesPlace(p, placeId)), [feed.posts, placeId]);
  const list = useMemo(() => arrangeFeed(mine, mode, me.id, now), [mine, mode, me.id, now]);
  const summary = useMemo(() => summarizePlaces(mine, me.id, now)[0], [mine, me.id, now]);
  const title = place?.name ?? name ?? 'Place';

  const header = (
    <View>
      {place?.photoUrl ? <Image source={{ uri: place.photoUrl }} style={styles.hero} accessibilityLabel={`Photo of ${title}`} /> : null}
      {place?.photoCredit ? <Text style={styles.credit}>Photo: {place.photoCredit}</Text> : null}
      <Text style={styles.title} accessibilityRole="header">{title}</Text>
      {place?.description ? <Text style={styles.desc}>{place.description}</Text> : null}
      <View style={styles.stats}>
        {summary?.rating ? (
          <View style={styles.stat}>
            <Stars value={summary.rating} size={17} />
            <Text style={styles.statText}>
              {summary.rating} from {summary.reviews} review{summary.reviews === 1 ? '' : 's'}
            </Text>
          </View>
        ) : (
          <Text style={[styles.statText, { marginLeft: 0 }]}>No star ratings yet</Text>
        )}
        {summary?.live ? <Text style={[styles.statText, { color: colors.primary, fontWeight: '700' }]}>● {summary.live} happening now</Text> : null}
      </View>
      {feed.error ? <Notice tone="danger" alert>{feed.error}</Notice> : null}
      <View style={{ marginTop: space.md, marginBottom: space.md }}>
        <SortSwitch value={mode} onChange={setMode} />
      </View>
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Stack.Screen options={{ title }} />
      <FlatList
        data={list}
        keyExtractor={(p) => p.id}
        renderItem={({ item }) => (
          <PostCard post={item} viewerId={me.id} now={now} onHelpful={feed.toggleHelpful} onReport={feed.report} onDelete={feed.remove} />
        )}
        ListHeaderComponent={header}
        ListEmptyComponent={feed.loading ? <ActivityIndicator color={colors.primary} style={{ marginTop: space.xl }} /> : <EmptyFeed mode={mode} />}
        contentContainerStyle={styles.content}
      />
      <PostBar
        label="Post about this place"
        onPress={() =>
          router.push({
            pathname: '/compose',
            params: placeId.startsWith('name:') ? { cityId, placeName: title } : { cityId, placeId },
          })
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, width: '100%', maxWidth: 640, alignSelf: 'center', paddingBottom: space.xxl },
  hero: { width: '100%', aspectRatio: 16 / 9, borderRadius: radius.lg, backgroundColor: colors.surface },
  credit: { fontSize: 12, color: colors.muted, marginTop: 4 },
  title: { fontFamily: fonts.display, fontSize: 28, color: colors.text, marginTop: space.md, letterSpacing: -0.4 },
  desc: { fontSize: 15, color: colors.text, marginTop: space.xs, lineHeight: 22 },
  stats: { marginTop: space.md, marginBottom: space.sm, gap: 6 },
  stat: { flexDirection: 'row', alignItems: 'center' },
  statText: { fontSize: 14, color: colors.muted, marginLeft: 6 },
});
