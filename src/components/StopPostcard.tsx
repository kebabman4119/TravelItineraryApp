/**
 * The "postcard" a plan stop opens into: its photos (tap left/right to flip),
 * what it is and what it's known for, rating, cost and usual visit length, and, under
 * "Read more", the full story, what people say and where each fact came from.
 * Google details load only when a stop is opened, so closed stops cost nothing.
 */
import { LinearGradient } from 'expo-linear-gradient';
import { useMemo, useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { cardSummary, hasRealDescription, textCredit } from '../core/describe';
import { ratingLabel } from '../core/googlePlaces';
import { formatDuration } from '../core/time';
import type { Attraction, NeighborhoodProperties } from '../core/types';
import { useGoogleDetails, usePhotoGallery } from '../state/useGooglePhoto';
import { Icon, type IconName } from './Icon';
import { PhotoPager } from './PhotoPager';
import { PeopleSay, Rating } from './SwipeCard';
import { Text } from './Text';
import { CATEGORY_STYLE, colors, COST_LABEL, fonts, radius } from './theme';
import { focusRing } from './ui';

interface Props {
  attraction: Attraction;
  cityName: string | undefined;
  area?: NeighborhoodProperties;
}

export function StopPostcard({ attraction: a, cityName, area }: Props) {
  const slides = usePhotoGallery(a, cityName);
  const details = useGoogleDetails(a, cityName);
  const [more, setMore] = useState(false);

  // Same rules as the swipe card: Google's text only stands in for a line built from map details,
  // and otherwise backs up a source that doesn't say what the place is known for.
  const gText = details?.editorial && !hasRealDescription(a) ? { text: details.editorial, mapsUri: details.mapsUri } : undefined;
  const text = gText?.text ?? a.description;
  const gKnown = !gText && details?.editorial ? details.editorial : undefined;
  const summary = useMemo(() => cardSummary(text, gKnown), [text, gKnown]);
  const usesGKnown = !!gKnown && summary.includes(gKnown.trim().slice(0, 30));
  const tCredit = gText ? 'Text: Google Maps' : textCredit(a.descriptionSource);
  const creditUrl = gText ? gText.mapsUri : a.descriptionSource?.url;
  const facts = hasRealDescription(a) || gText ? (a.facts ?? []).slice(0, 4) : [];
  const rating = details ? ratingLabel(details.rating, details.ratingCount) : undefined;
  const hasMore = (!!text && text.trim() !== summary.trim()) || !!details?.reviewSummary || !!details?.reviews.length || facts.length > 0 || !!tCredit;

  return (
    <View style={styles.card}>
      <View style={[styles.photo, { backgroundColor: CATEGORY_STYLE[a.categories[0]].color }]}>
        <PhotoPager id={a.id} name={a.name} category={a.categories[0]} slides={slides} />
        <LinearGradient colors={['rgba(20,12,8,0)', 'rgba(20,12,8,0.75)']} locations={[0.45, 1]} style={StyleSheet.absoluteFill} pointerEvents="none" />
        <View style={styles.tags} pointerEvents="none">
          {a.categories.slice(0, 2).map((c) => (
            <View key={c} style={styles.tag}>
              <Icon name={CATEGORY_STYLE[c].icon} size={13} color="#fff" />
              <Text style={styles.tagText}>{CATEGORY_STYLE[c].label}</Text>
            </View>
          ))}
          {area ? (
            <View style={styles.tag}>
              <Icon name="map-pin" size={13} color="#fff" />
              <Text style={styles.tagText} numberOfLines={1}>{area.name.length > 22 ? `${area.name.slice(0, 21).trim()}…` : area.name}</Text>
            </View>
          ) : null}
        </View>
      </View>

      <View style={styles.body}>
        {/* Closed: one or two sentences, like a tip on a postcard. Read more swaps in the whole story. */}
        {more && text ? <Text style={styles.desc}>{text}</Text> : summary ? <Text style={styles.tip}>{summary}</Text> : null}
        <View style={styles.facts}>
          {rating ? <Fact icon="star" label="Google rating" value={rating.split(' ')[0]} /> : null}
          <Fact icon="wallet" label="Cost" value={COST_LABEL[a.cost]} />
          <Fact icon="clock" label="Usual visit" value={`~${formatDuration(a.visitMinutes.typical)}`} />
        </View>

        {more ? (
          <View>
            {tCredit ? (
              <Pressable
                disabled={!creditUrl}
                onPress={() => creditUrl && Linking.openURL(creditUrl)}
                accessibilityRole={creditUrl ? 'link' : 'text'}
                accessibilityLabel={creditUrl ? `${tCredit}. Opens the source.` : tCredit}
                hitSlop={8}
              >
                <Text style={styles.credit}>{tCredit}{creditUrl ? ' ↗' : ''}</Text>
              </Pressable>
            ) : null}
            {usesGKnown && details ? (
              <Pressable
                disabled={!details.mapsUri}
                onPress={() => details.mapsUri && Linking.openURL(details.mapsUri)}
                accessibilityRole={details.mapsUri ? 'link' : 'text'}
                accessibilityLabel={`Google Maps says: ${gKnown}. Opens Google Maps.`}
                hitSlop={8}
              >
                <Text style={styles.credit}>“{gKnown}” · Google Maps{details.mapsUri ? ' ↗' : ''}</Text>
              </Pressable>
            ) : null}
            {details ? <Rating d={details} /> : null}
            {details ? <PeopleSay d={details} more /> : null}
            {facts.length ? <Text style={styles.chips}>{facts.join(' · ')}</Text> : null}
            {area?.character ? (
              <View style={styles.metaRow}>
                <Icon name="map-pin" size={14} color={colors.muted} />
                <Text style={styles.meta}>
                  {area.name}: {area.character}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}

        {hasMore ? (
          <Pressable
            onPress={() => setMore((v) => !v)}
            accessibilityRole="button"
            accessibilityState={{ expanded: more }}
            accessibilityLabel={more ? `Show less about ${a.name}` : `Read more about ${a.name}: full story, reviews and sources`}
            hitSlop={8}
            style={(state) => [styles.moreBtn, focusRing(state)]}
          >
            <Text style={styles.moreText}>{more ? 'Show less' : 'Read more'}</Text>
            <Icon name={more ? 'chevron-up' : 'chevron-down'} size={15} color={colors.primary} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

function Fact({ icon, label, value }: { icon: IconName; label: string; value: string }) {
  return (
    <View style={styles.fact} accessible accessibilityLabel={`${label}: ${value}`}>
      <Icon name={icon} size={14} color={icon === 'star' ? colors.star : colors.muted} fill={icon === 'star' ? colors.star : undefined} />
      <Text style={styles.factText}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginBottom: 10, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  photo: { height: 200, overflow: 'hidden' },
  tags: { position: 'absolute', left: 12, right: 12, bottom: 10, flexDirection: 'row', flexWrap: 'wrap' },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(255,255,255,0.22)', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4, marginRight: 6, marginTop: 4, maxWidth: 200 },
  tagText: { color: '#fff', fontSize: 12, fontWeight: '600' },
  body: { paddingHorizontal: 14, paddingTop: 12, paddingBottom: 10 },
  tip: { fontFamily: fonts.displayItalic, fontSize: 17, lineHeight: 24, color: colors.text },
  facts: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 4, marginTop: 10 },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  factText: { fontSize: 13, fontWeight: '600', color: colors.text },
  metaRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginTop: 8 },
  meta: { flex: 1, color: colors.muted, fontSize: 13, lineHeight: 18 },
  desc: { fontSize: 15, lineHeight: 22, color: colors.text },
  credit: { color: colors.muted, fontSize: 12, marginTop: 4 },
  chips: { marginTop: 8, color: colors.text, fontSize: 13, fontWeight: '600' },
  moreBtn: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 3, minHeight: 36, marginTop: 4 },
  moreText: { color: colors.primary, fontSize: 14, fontWeight: '700' },
});
