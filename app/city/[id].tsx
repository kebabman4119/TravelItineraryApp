/**
 * A city's feed: everything travelers posted there, newest, most helpful, or live
 * right now, with the places people are talking about on top.
 */
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';

import { Icon } from '../../src/components/Icon';
import { Text } from '../../src/components/Text';
import { colors, fonts, radius, space } from '../../src/components/theme';
import { Notice, focusRing } from '../../src/components/ui';
import { arrangeFeed, placeKey, summarizePlaces, type PlaceSummary, type SortMode } from '../../src/social/feed';
import { EmptyFeed, PostBar, SortSwitch, useNow } from '../../src/social/components/FeedScaffold';
import { PostCard } from '../../src/social/components/PostCard';
import { useCityFeed, useCityPlaces } from '../../src/social/hooks';
import { useSocial } from '../../src/social/SocialContext';
import type { Post } from '../../src/social/types';

function PlaceChip({ s, onPress }: { s: PlaceSummary; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${s.placeName}, ${s.posts} posts`} style={(st) => [styles.chip, focusRing(st)]}>
      {s.photoUri ? <Image source={{ uri: s.photoUri }} style={styles.chipPhoto} /> : <View style={[styles.chipPhoto, styles.chipBlank]}><Icon name="map-pin" size={20} color={colors.primary} /></View>}
      <View style={{ padding: space.sm }}>
        <Text style={styles.chipName} numberOfLines={1}>{s.placeName}</Text>
        <Text style={styles.chipMeta} numberOfLines={1}>
          {s.live ? <Text style={{ color: colors.primary, fontWeight: '700' }}>● {s.live} live · </Text> : null}
          {s.rating ? `★ ${s.rating} · ` : ''}
          {s.posts} post{s.posts === 1 ? '' : 's'}
        </Text>
      </View>
    </Pressable>
  );
}

export default function CityFeed() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { me } = useSocial();
  const { destination } = useCityPlaces(id);
  const feed = useCityFeed(id);
  const [mode, setMode] = useState<SortMode>('latest');
  const now = useNow();

  // Coming back from "New post" shows it straight away.
  const { reload } = feed;
  useFocusEffect(useCallback(() => void reload(), [reload]));

  const list = useMemo(() => arrangeFeed(feed.posts, mode, me.id, now), [feed.posts, mode, me.id, now]);
  const places = useMemo(() => summarizePlaces(feed.posts, me.id, now).slice(0, 12), [feed.posts, me.id, now]);
  const cityName = destination?.name ?? 'City';

  const openPlace = useCallback(
    (placeId: string, name: string) => router.push({ pathname: '/place', params: { cityId: id, placeId, name } }),
    [id],
  );
  const onPlace = useCallback((p: Post) => openPlace(placeKey(p), p.placeName), [openPlace]);

  const header = (
    <View>
      <Text style={styles.title} accessibilityRole="header">{cityName}</Text>
      <Text style={styles.sub}>{destination?.country ? `${destination.country} · ` : ''}What travelers are saying here</Text>
      {feed.error ? (
        <Notice tone="danger" alert style={{ marginTop: space.md }}>{feed.error}</Notice>
      ) : null}
      {places.length ? (
        <>
          <Text style={styles.section} accessibilityRole="header">Places people are talking about</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -space.lg }} contentContainerStyle={{ paddingHorizontal: space.lg }}>
            {places.map((s) => (
              <PlaceChip key={s.placeId} s={s} onPress={() => openPlace(s.placeId, s.placeName)} />
            ))}
          </ScrollView>
        </>
      ) : null}
      <View style={{ marginTop: space.lg, marginBottom: space.md }}>
        <SortSwitch value={mode} onChange={setMode} />
      </View>
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <FlatList
        data={list}
        keyExtractor={(p) => p.id}
        renderItem={({ item }) => (
          <PostCard post={item} viewerId={me.id} now={now} onHelpful={feed.toggleHelpful} onReport={feed.report} onDelete={feed.remove} onPlace={onPlace} />
        )}
        ListHeaderComponent={header}
        ListEmptyComponent={feed.loading ? <ActivityIndicator color={colors.primary} style={{ marginTop: space.xl }} /> : <EmptyFeed mode={mode} />}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={feed.loading && feed.posts.length > 0} onRefresh={feed.reload} tintColor={colors.primary} />}
        initialNumToRender={6}
        windowSize={7}
      />
      <PostBar label={`Post from ${cityName}`} onPress={() => router.push({ pathname: '/compose', params: { cityId: id } })} />
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, width: '100%', maxWidth: 640, alignSelf: 'center', paddingBottom: space.xxl },
  title: { fontFamily: fonts.display, fontSize: 30, color: colors.text, letterSpacing: -0.5 },
  sub: { color: colors.muted, fontSize: 15, marginTop: 2 },
  section: { fontWeight: '700', fontSize: 15, color: colors.text, marginTop: space.lg, marginBottom: space.sm },
  chip: { width: 170, backgroundColor: colors.card, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, marginRight: space.sm, overflow: 'hidden' },
  chipPhoto: { width: '100%', height: 84, backgroundColor: colors.surface },
  chipBlank: { alignItems: 'center', justifyContent: 'center' },
  chipName: { fontWeight: '700', fontSize: 14, color: colors.text },
  chipMeta: { fontSize: 12, color: colors.muted, marginTop: 2 },
});
