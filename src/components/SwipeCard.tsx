import { useEffect, useMemo, useState } from 'react';
import { Animated, Linking, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from './Text';

import { openIntervals } from '../core/hours';
import { walkingKm } from '../core/scoring';
import { formatDuration, fromMinutes } from '../core/time';
import type { Attraction, NeighborhoodFeature, TripSettings } from '../core/types';
import { cardSummary, hasRealDescription, textCredit } from '../core/describe';
import { useGoogleDetails, usePhotoGallery } from '../state/useGooglePhoto';
import { ratingLabel, type GoogleDetails } from '../core/googlePlaces';
import { useTrip } from '../state/TripContext';
import { LinearGradient } from 'expo-linear-gradient';
import { PhotoPager } from './PhotoPager';

import { CautionBadge, cautionStyle } from './CautionBadge';
import { focusRing } from './ui';
import { Icon, type IconName } from './Icon';
import { CATEGORY_STYLE, colors, COST_LABEL, fonts, radius, shadow } from './theme';

interface Props {
  attraction: Attraction;
  settings: TripSettings;
  neighborhood?: NeighborhoodFeature;
  variety?: boolean;
  rainExpected?: boolean;
}

function hoursToday(a: Attraction, date: string): string {
  if (a.hours.unknown && !a.hours.weekly) return 'Hours not listed. Check before you go.';
  if (a.hours.alwaysOpen) return 'Open 24 h';
  const ivs = openIntervals(a.hours, date).filter((iv) => iv.end > iv.start);
  if (!ivs.length) return 'Closed today';
  const text = ivs.map((iv) => `${fromMinutes(iv.start)}–${fromMinutes(iv.end)}`).join(', ');
  return a.hours.unknown ? `Hours not listed; usually ${text}. Check before you go.` : `Open ${text}`;
}

export function SwipeCard({ attraction: a, settings, neighborhood, variety, rainExpected }: Props) {
  const primary = CATEGORY_STYLE[a.categories[0]];
  const km = walkingKm(settings.startPoint, a.location);
  const walkMin = (km / 4.5) * 60;
  const nb = neighborhood?.properties;
  const trip = useTrip();
  const city = trip.data?.destination.name;
  const slides = usePhotoGallery(a, city);
  const details = useGoogleDetails(a, city);
  // Google's own description only stands in for a line built from map details.
  const gText = details?.editorial && !hasRealDescription(a) ? { text: details.editorial, mapsUri: details.mapsUri } : undefined;
  const text = gText?.text ?? a.description;
  // Google's one-liner is usually what a place is known for; it backs up a source text that doesn't say.
  const gKnown = !gText && details?.editorial ? details.editorial : undefined;
  const summary = useMemo(() => cardSummary(text, gKnown), [text, gKnown]);
  const usesGKnown = !!gKnown && summary.includes(gKnown.trim().slice(0, 30));
  const tCredit = gText ? 'Text: Google Maps' : textCredit(a.descriptionSource);
  const creditUrl = gText ? gText.mapsUri : a.descriptionSource?.url;
  // Facts are already in a line built from them; next to real text they add something.
  const facts = hasRealDescription(a) || gText ? (a.facts ?? []).slice(0, 4) : [];
  const [more, setMore] = useState(false);
  const sheet = useState(() => new Animated.Value(0))[0];
  useEffect(() => {
    Animated.spring(sheet, { toValue: more ? 1 : 0, useNativeDriver: Platform.OS !== 'web', friction: 9, tension: 70 }).start();
  }, [more, sheet]);
  const caution = nb ? cautionStyle(nb) : undefined;
  const rating = details ? ratingLabel(details.rating, details.ratingCount) : undefined;

  return (
    <View style={styles.card}>
      {/* The photo is the card. */}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: primary.color }]}>
        <PhotoPager id={a.id} name={a.name} category={a.categories[0]} slides={slides} />
      </View>
      <LinearGradient colors={['rgba(20,12,8,0.35)', 'rgba(20,12,8,0)', 'rgba(20,12,8,0)', 'rgba(20,12,8,0.9)']} locations={[0, 0.2, 0.4, 1]} style={styles.photo} pointerEvents="none" />
      <View style={styles.badges} pointerEvents="none">
        {a.touristy ? <Badge icon="landmark" text="Touristy" /> : null}
        {variety ? <Badge icon="sparkles" text="Something different" /> : null}
        {rainExpected && a.indoor ? <Badge icon="cloud-rain" text="Good for rain" /> : null}
        {a.mealStop ? <Badge icon="utensils" text="Meal stop" /> : null}
      </View>

      <View style={styles.overlay}>
        <View style={styles.tags} pointerEvents="none">
          {a.categories.slice(0, 2).map((c) => (
            <View key={c} style={styles.tag}>
              <Icon name={CATEGORY_STYLE[c].icon} size={13} color="#fff" />
              <Text style={styles.tagText}>{CATEGORY_STYLE[c].label}</Text>
            </View>
          ))}
          {nb ? (
            <View style={styles.tag}>
              <Icon name="map-pin" size={13} color="#fff" />
              <Text style={styles.tagText} numberOfLines={1}>{shortArea(nb.name)}</Text>
            </View>
          ) : null}
        </View>
        <Text style={styles.name} numberOfLines={2} accessibilityRole="header">
          {a.name}
        </Text>
        {/* One or two whole sentences; the full text is under More. */}
        <Text style={styles.tip} numberOfLines={6}>
          {summary}
        </Text>
        <View style={styles.facts}>
          <Fact icon="clock" label="Visit" value={`~${formatDuration(a.visitMinutes.typical)}`} />
          <Fact icon="wallet" label="Cost" value={COST_LABEL[a.cost]} />
          <Fact icon="footprints" label="Distance" value={`${formatDuration(walkMin)} walk`} />
          {rating ? <Fact icon="star" label="Google rating" value={rating.split(' ')[0]} /> : null}
        </View>
        <View style={styles.footRow}>
          {caution && nb ? (
            <View style={styles.safe} accessible accessibilityLabel={`${caution.label} in ${nb.name}. Details under More.`}>
              <View style={[styles.safeDot, { backgroundColor: caution.label === 'Low caution' ? colors.glow : caution.dot }]} />
              <Text style={styles.safeText}>{caution.label}</Text>
            </View>
          ) : (
            <View />
          )}
          <Pressable onPress={() => setMore(true)} accessibilityRole="button" accessibilityLabel={`More about ${a.name}: hours, reviews, area and sources`} hitSlop={8} style={(state) => [styles.moreBtn, focusRing(state)]}>
            <Text style={styles.moreBtnText}>More</Text>
            <Icon name="chevron-up" size={16} color="#fff" />
          </Pressable>
        </View>
      </View>

      {/* Everything else slides up over the photo on paper: hours, reviews, the area and where each fact came from. */}
      <Animated.View
        pointerEvents={more ? 'auto' : 'none'}
        style={[styles.sheet, { opacity: sheet, transform: [{ translateY: sheet.interpolate({ inputRange: [0, 1], outputRange: [60, 0] }) }] }]}
        accessibilityElementsHidden={!more}
        importantForAccessibility={more ? 'auto' : 'no-hide-descendants'}
      >
        <View style={styles.sheetHead}>
          <Text style={styles.sheetTitle} numberOfLines={1}>{a.name}</Text>
          <Pressable onPress={() => setMore(false)} accessibilityRole="button" accessibilityLabel="Show less" hitSlop={8} style={(state) => [styles.closeBtn, focusRing(state)]}>
            <Icon name="chevron-down" size={20} color={colors.text} />
          </Pressable>
        </View>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.body}>
          <View style={styles.sheetFacts}>
            <Text style={styles.factValue}>~{formatDuration(a.visitMinutes.typical)} · {COST_LABEL[a.cost]} · {km.toFixed(1)} km · {formatDuration(walkMin)} walk</Text>
          </View>
          {details ? <Rating d={details} /> : null}
          {nb ? <CautionBadge neighborhood={nb} /> : null}
          <Text style={styles.desc}>{text}</Text>
          {tCredit ? (
            <Pressable
              disabled={!creditUrl}
              onPress={() => creditUrl && Linking.openURL(creditUrl)}
              accessibilityRole={creditUrl ? 'link' : 'text'}
              accessibilityLabel={creditUrl ? `${tCredit}. Opens the source.` : tCredit}
              hitSlop={8}
            >
              <Text style={styles.textCredit}>{tCredit}{creditUrl ? ' ↗' : ''}</Text>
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
              <Text style={styles.desc}>{gKnown}</Text>
              <Text style={styles.textCredit}>Text: Google Maps{details.mapsUri ? ' ↗' : ''}</Text>
            </Pressable>
          ) : null}
          {details ? <PeopleSay d={details} more /> : null}
          {facts.length ? <Text style={styles.chips}>{facts.join(' · ')}</Text> : null}
          <View style={styles.metaRow}>
            <Icon name="clock" size={14} color={colors.muted} />
            <Text style={styles.meta}>{hoursToday(a, settings.date)}</Text>
          </View>
          {nb ? (
            <View style={styles.metaRow}>
              <Icon name="map-pin" size={14} color={colors.muted} />
              <Text style={styles.meta}>
                {nb.name}: {nb.character}
              </Text>
            </View>
          ) : null}
        </ScrollView>
      </Animated.View>
    </View>
  );
}

/** "Baixa & Chiado: grand 18th-century grid" -> "Baixa & Chiado". */
function shortArea(name: string): string {
  return name.length > 22 ? `${name.slice(0, 21).trim()}…` : name;
}

/** "★ 4.6 (12,345) · Google Maps ↗", linking to the place on Google Maps as Google asks. */
export function Rating({ d }: { d: GoogleDetails }) {
  const label = ratingLabel(d.rating, d.ratingCount);
  if (!label) return null;
  return (
    <Pressable
      style={styles.rating}
      disabled={!d.mapsUri}
      onPress={() => d.mapsUri && Linking.openURL(d.mapsUri)}
      accessibilityRole={d.mapsUri ? 'link' : 'text'}
      accessibilityLabel={`Rated ${d.rating!.toFixed(1)} out of 5${d.ratingCount ? ` from ${d.ratingCount.toLocaleString('en-US')} reviews` : ''} on Google Maps.${d.mapsUri ? ' Opens Google Maps.' : ''}`}
      hitSlop={6}
    >
      <Icon name="star" size={15} color={colors.star} fill={colors.star} />
      <Text style={styles.ratingText}>{label}</Text>
      <Text style={styles.textCredit}> · Google Maps{d.mapsUri ? ' ↗' : ''}</Text>
    </Pressable>
  );
}

/** What visitors like: Google's review summary (with its Gemini disclosure) or a couple of real reviews, each credited. */
export function PeopleSay({ d, more }: { d: GoogleDetails; more: boolean }) {
  if (!d.reviewSummary && !d.reviews.length) return null;
  const open = (url?: string) => url && Linking.openURL(url);
  return (
    <View style={styles.say}>
      <Text style={styles.sayTitle}>What people say</Text>
      {d.reviewSummary ? (
        <>
          <Text style={styles.sayText} numberOfLines={more ? undefined : 3}>
            {d.reviewSummary.text}
          </Text>
          <Pressable
            disabled={!d.reviewSummary.reviewsUri}
            onPress={() => open(d.reviewSummary?.reviewsUri ?? d.mapsUri)}
            accessibilityRole="link"
            accessibilityLabel={`${d.reviewSummary.disclosure}. Opens the reviews on Google Maps.`}
            hitSlop={6}
          >
            <Text style={styles.textCredit}>{d.reviewSummary.disclosure} · Reviews on Google Maps ↗</Text>
          </Pressable>
        </>
      ) : (
        d.reviews.slice(0, more ? 2 : 1).map((r, n) => (
          <View key={n} style={styles.review}>
            <Text style={styles.sayText} numberOfLines={more ? undefined : 2}>
              “{r.text}”
            </Text>
            <Pressable
              disabled={!r.authorUri}
              onPress={() => open(r.authorUri)}
              accessibilityRole={r.authorUri ? 'link' : 'text'}
              accessibilityLabel={`Review by ${r.author} on Google Maps${r.rating ? `, ${r.rating} stars` : ''}.`}
              hitSlop={6}
            >
              <Text style={styles.textCredit}>
                {r.rating ? `${'★'.repeat(Math.round(r.rating))} ` : ''}
                {r.author}
                {r.when ? `, ${r.when}` : ''} · Google Maps{r.authorUri ? ' ↗' : ''}
              </Text>
            </Pressable>
          </View>
        ))
      )}
    </View>
  );
}

function Badge({ text, icon }: { text: string; icon: IconName }) {
  return (
    <View style={styles.badge}>
      <Icon name={icon} size={13} color={colors.text} />
      <Text style={styles.badgeText}>{text}</Text>
    </View>
  );
}

function Fact({ icon, label, value }: { icon: IconName; label: string; value: string }) {
  return (
    <View style={styles.fact} accessible accessibilityLabel={`${label}: ${value}`}>
      <Icon name={icon} size={15} color="rgba(255,255,255,0.85)" fill={icon === 'star' ? 'rgba(255,255,255,0.85)' : undefined} />
      <Text style={styles.factOnPhoto}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  photo: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  rating: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 8 },
  ratingText: { fontSize: 14, fontWeight: '700', color: colors.text },
  say: { marginTop: 10, paddingLeft: 10, borderLeftWidth: 3, borderLeftColor: colors.border },
  sayTitle: { fontSize: 12, fontWeight: '700', color: colors.muted, textTransform: 'uppercase', letterSpacing: 0.6 },
  sayText: { marginTop: 3, fontSize: 14, lineHeight: 20, color: colors.text, fontStyle: 'italic' },
  review: { marginTop: 2 },
  card: { flex: 1, backgroundColor: colors.night, borderRadius: radius.xl, overflow: 'hidden', ...shadow.raised },
  badges: { position: 'absolute', top: 18, left: 12, right: 120, flexDirection: 'row', flexWrap: 'wrap' },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(255,255,255,0.94)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5, marginRight: 6, marginBottom: 6 },
  badgeText: { color: colors.text, fontSize: 12, fontWeight: '700' },
  overlay: { position: 'absolute', left: 18, right: 18, bottom: 16 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 8 },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(255,255,255,0.2)', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4, marginRight: 6, marginBottom: 4, maxWidth: 200 },
  tagText: { color: '#fff', fontSize: 12, fontWeight: '600' },
  name: { fontFamily: fonts.display, fontSize: 32, lineHeight: 35, letterSpacing: -0.6, color: '#fff' },
  tip: { fontFamily: fonts.displayItalic, fontSize: 17, lineHeight: 23, color: 'rgba(255,255,255,0.95)', marginTop: 6 },
  facts: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 4, marginTop: 10 },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  factOnPhoto: { fontSize: 13, fontWeight: '600', color: '#fff' },
  footRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 },
  safe: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  safeDot: { width: 7, height: 7, borderRadius: 4 },
  safeText: { color: '#fff', fontSize: 12, fontWeight: '600' },
  moreBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 36, paddingHorizontal: 12, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.2)' },
  moreBtnText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, top: '22%', backgroundColor: colors.bg, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl },
  sheetHead: { flexDirection: 'row', alignItems: 'center', paddingLeft: 16, paddingRight: 6, paddingTop: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  sheetTitle: { flex: 1, fontFamily: fonts.display, fontSize: 20, color: colors.text },
  closeBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  sheetFacts: { flexDirection: 'row' },
  body: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 18 },
  desc: { marginTop: 10, fontSize: 15, lineHeight: 22, color: colors.text },
  textCredit: { color: colors.muted, fontSize: 12, marginTop: 2 },
  chips: { marginTop: 6, color: colors.text, fontSize: 13, fontWeight: '600' },
  factValue: { fontSize: 14, fontWeight: '600', color: colors.text },
  metaRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginTop: 8 },
  meta: { flex: 1, color: colors.muted, fontSize: 13, lineHeight: 18 },
});
