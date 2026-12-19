import { useState } from 'react';
import { Image, Linking, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Text } from './Text';

import { openIntervals } from '../core/hours';
import { walkingKm } from '../core/scoring';
import { formatDuration, fromMinutes } from '../core/time';
import type { Attraction, NeighborhoodFeature, TripSettings } from '../core/types';
import { hasRealDescription, textCredit } from '../core/describe';
import { useGooglePhoto, useGoogleSummary } from '../state/useGooglePhoto';
import { useTrip } from '../state/TripContext';
import { LinearGradient } from 'expo-linear-gradient';
import { PlaceArt } from './PlaceArt';

import { CautionBadge } from './CautionBadge';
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
  const g = useGooglePhoto(a, trip.data?.destination.name);
  const gText = useGoogleSummary(a, trip.data?.destination.name);
  const text = gText?.text ?? a.description;
  const tCredit = gText ? 'Text: Google Maps' : textCredit(a.descriptionSource);
  const creditUrl = gText ? gText.mapsUri : a.descriptionSource?.url;
  // Facts are already in a line built from them; next to real text they add something.
  const facts = hasRealDescription(a) || gText ? (a.facts ?? []).slice(0, 4) : [];
  const { height } = useWindowDimensions();
  const [more, setMore] = useState(false);
  const artHeight = height < 720 ? 170 : Math.min(280, Math.round(height * 0.31));
  const credit = g
    ? { text: `Photo: ${g.authorName} · ${g.credit}`, url: g.authorUri ?? g.mapsUri, a11y: `Photo by ${g.authorName} on ${g.credit}. Opens it on Google Maps.` }
    : a.photoUrl && a.photoCredit
      ? { text: a.photoCredit, url: a.photoPage, a11y: `${a.photoCredit}. Opens the page with the author and license.` }
      : a.photoUrl
        ? undefined
        : { text: 'Illustration · no photo yet', url: undefined, a11y: 'Illustration. No photo of this place yet.' };
  const photoUri = g?.uri ?? a.photoUrl;

  return (
    <View style={styles.card}>
      <View style={[styles.art, { height: artHeight, backgroundColor: primary.color }]}>
        {photoUri ? (
          <Image source={{ uri: photoUri }} style={styles.photo} resizeMode="cover" accessibilityLabel={`Photo of ${a.name}`} />
        ) : (
          <PlaceArt id={a.id} category={a.categories[0]} label={false} />
        )}
        <LinearGradient colors={['rgba(20,12,8,0)', 'rgba(20,12,8,0.78)']} locations={[0.35, 1]} style={styles.photo} pointerEvents="none" />
        <View style={styles.badges}>
          {a.touristy ? <Badge icon="landmark" text="Touristy" /> : null}
          {variety ? <Badge icon="sparkles" text="Something different" /> : null}
          {rainExpected && a.indoor ? <Badge icon="cloud-rain" text="Good for rain" /> : null}
          {a.mealStop ? <Badge icon="utensils" text="Meal stop" /> : null}
        </View>
        {credit ? (
          <Pressable
            style={styles.creditBtn}
            hitSlop={8}
            disabled={!credit.url}
            onPress={() => credit.url && Linking.openURL(credit.url)}
            accessibilityRole={credit.url ? 'link' : 'text'}
            accessibilityLabel={credit.a11y}
          >
            <Text style={styles.credit} numberOfLines={1}>
              {credit.text}
              {credit.url ? ' ↗' : ''}
            </Text>
          </Pressable>
        ) : null}
        <View style={styles.overlay}>
          <View style={styles.tags}>
            {a.categories.slice(0, 2).map((c) => (
              <View key={c} style={styles.tag}>
                <Icon name={CATEGORY_STYLE[c].icon} size={13} color="#fff" />
                <Text style={styles.tagText}>{CATEGORY_STYLE[c].label}</Text>
              </View>
            ))}
          </View>
          <Text style={styles.name} numberOfLines={2} accessibilityRole="header">
            {a.name}
          </Text>
        </View>
      </View>

      <View style={styles.body}>
        <View style={styles.facts}>
          <Fact icon="clock" label="Visit" value={`~${formatDuration(a.visitMinutes.typical)}`} />
          <Fact icon="wallet" label="Cost" value={COST_LABEL[a.cost]} />
          <Fact icon="footprints" label="Distance" value={`${km.toFixed(1)} km · ${formatDuration(walkMin)}`} />
        </View>
        {nb ? <CautionBadge neighborhood={nb} /> : null}
        <Text style={styles.desc} numberOfLines={more ? undefined : 3}>
          {text}
        </Text>
        <View style={styles.textFoot}>
          {text.length > 110 ? (
            <Pressable onPress={() => setMore((m) => !m)} accessibilityRole="button" hitSlop={8}>
              <Text style={styles.more}>{more ? 'Show less' : 'More'}</Text>
            </Pressable>
          ) : null}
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
        </View>
        {facts.length ? (
          <Text style={styles.chips} numberOfLines={1}>
            {facts.join(' · ')}
          </Text>
        ) : null}
        <View style={styles.metaRow}>
          <Icon name="clock" size={14} color={colors.muted} />
          <Text style={styles.meta}>{hoursToday(a, settings.date)}</Text>
        </View>
        {nb ? (
          <View style={styles.metaRow}>
            <Icon name="map-pin" size={14} color={colors.muted} />
            <Text style={styles.meta} numberOfLines={2}>
              {nb.name}: {nb.character}
            </Text>
          </View>
        ) : null}
      </View>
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
      <Icon name={icon} size={16} color={colors.primary} />
      <Text style={styles.factValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  photo: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  creditBtn: { position: 'absolute', right: 10, top: 10, maxWidth: '55%' },
  credit: { fontSize: 11, color: '#fff', backgroundColor: 'rgba(0,0,0,.5)', paddingHorizontal: 7, paddingVertical: 3, borderRadius: 999 },
  card: {
    flex: 1,
    backgroundColor: colors.card,
    borderRadius: radius.xl,
    overflow: 'hidden',
    ...shadow.raised,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  art: { overflow: 'hidden' },
  more: { color: colors.link, fontSize: 13, fontWeight: '700', marginTop: 4, marginRight: 14, textDecorationLine: 'underline' },
  badges: { position: 'absolute', top: 10, left: 10, right: 120, flexDirection: 'row', flexWrap: 'wrap' },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(255,255,255,0.94)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5, marginRight: 6, marginBottom: 6 },
  badgeText: { color: colors.text, fontSize: 12, fontWeight: '700' },
  overlay: { position: 'absolute', left: 16, right: 16, bottom: 14 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 6 },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(255,255,255,0.2)', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4, marginRight: 6 },
  tagText: { color: '#fff', fontSize: 12, fontWeight: '600' },
  name: { fontFamily: fonts.display, fontSize: 28, lineHeight: 32, letterSpacing: -0.4, color: '#fff' },
  body: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 14, flex: 1, overflow: 'hidden' },
  desc: { marginTop: 10, fontSize: 15, lineHeight: 22, color: colors.text },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  textFoot: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginTop: 2 },
  textCredit: { color: colors.muted, fontSize: 12 },
  chips: { marginTop: 6, color: colors.text, fontSize: 13, fontWeight: '600' },
  factValue: { fontSize: 14, fontWeight: '600', color: colors.text },
  metaRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginTop: 8 },
  meta: { flex: 1, color: colors.muted, fontSize: 13, lineHeight: 18 },
});
