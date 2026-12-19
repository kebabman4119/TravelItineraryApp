import { useState } from 'react';
import { Image, Linking, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { openIntervals } from '../core/hours';
import { walkingKm } from '../core/scoring';
import { formatDuration, fromMinutes } from '../core/time';
import type { Attraction, NeighborhoodFeature, TripSettings } from '../core/types';
import { hasRealDescription, textCredit } from '../core/describe';
import { useGooglePhoto, useGoogleSummary } from '../state/useGooglePhoto';
import { useTrip } from '../state/TripContext';
import { CautionBadge } from './CautionBadge';
import { CATEGORY_STYLE, colors, COST_LABEL } from './theme';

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
  const credit = gText ? 'Text: Google Maps' : textCredit(a.descriptionSource);
  const creditUrl = gText ? gText.mapsUri : a.descriptionSource?.url;
  // Facts are already in a line built from them; next to real text they add something.
  const facts = hasRealDescription(a) || gText ? (a.facts ?? []).slice(0, 4) : [];
  const { height } = useWindowDimensions();
  const [more, setMore] = useState(false);
  const artHeight = height < 720 ? 104 : 150;

  return (
    <View style={styles.card}>
      <View style={[styles.art, { height: artHeight, backgroundColor: primary.color }]}>
        {g ? (
          <>
            <Image source={{ uri: g.uri }} style={styles.photo} resizeMode="cover" accessibilityLabel={`Photo of ${a.name}`} />
            <Pressable
              style={styles.creditBtn}
              hitSlop={8}
              onPress={() => Linking.openURL(g.authorUri ?? g.mapsUri)}
              accessibilityRole="link"
              accessibilityLabel={`Photo by ${g.authorName} on ${g.credit}. Opens it on Google Maps.`}
            >
              <Text style={styles.credit}>Photo: {g.authorName} · {g.credit} ↗</Text>
            </Pressable>
          </>
        ) : a.photoUrl ? (
          <>
            <Image source={{ uri: a.photoUrl }} style={styles.photo} resizeMode="cover" accessibilityLabel={`Photo of ${a.name}`} />
            {a.photoCredit ? (
              <Pressable
                style={styles.creditBtn}
                hitSlop={8}
                disabled={!a.photoPage}
                onPress={() => a.photoPage && Linking.openURL(a.photoPage)}
                accessibilityRole={a.photoPage ? 'link' : 'text'}
                accessibilityLabel={`${a.photoCredit}. Opens the page with the author and license.`}
              >
                <Text style={styles.credit}>{a.photoCredit}{a.photoPage ? ' ↗' : ''}</Text>
              </Pressable>
            ) : null}
          </>
        ) : (
          <Text style={styles.emoji} accessibilityElementsHidden importantForAccessibility="no">
            {primary.emoji}
          </Text>
        )}
        <View style={styles.badges}>
          {variety ? <Badge text="Something different" /> : null}
          {rainExpected && a.indoor ? <Badge text="☔ Good for rain" /> : null}
          {a.mealStop ? <Badge text="Meal stop" /> : null}
        </View>
      </View>

      <View style={styles.body}>
        <Text style={styles.name} numberOfLines={2}>
          {a.name}
        </Text>
        <Text style={styles.categories}>{a.categories.map((c) => CATEGORY_STYLE[c].label).join(' · ')}</Text>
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
          {credit ? (
            <Pressable
              disabled={!creditUrl}
              onPress={() => creditUrl && Linking.openURL(creditUrl)}
              accessibilityRole={creditUrl ? 'link' : 'text'}
              accessibilityLabel={creditUrl ? `${credit}. Opens the source.` : credit}
              hitSlop={8}
            >
              <Text style={styles.textCredit}>{credit}{creditUrl ? ' ↗' : ''}</Text>
            </Pressable>
          ) : null}
        </View>
        {facts.length ? (
          <Text style={styles.chips} numberOfLines={1}>
            {facts.join(' · ')}
          </Text>
        ) : null}

        <View style={styles.facts}>
          <Fact label="Visit" value={`~${formatDuration(a.visitMinutes.typical)}`} />
          <Fact label="Cost" value={COST_LABEL[a.cost]} />
          <Fact label="Distance" value={`${km.toFixed(1)} km · ${formatDuration(walkMin)} walk`} />
        </View>
        <Text style={styles.meta}>{hoursToday(a, settings.date)}</Text>
        {nb ? (
          <Text style={styles.meta} numberOfLines={2}>
            📍 {nb.name}: {nb.character}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

function Badge({ text }: { text: string }) {
  return (
    <View style={styles.badge}>
      <Text style={styles.badgeText}>{text}</Text>
    </View>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.fact}>
      <Text style={styles.factLabel}>{label}</Text>
      <Text style={styles.factValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  photo: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  creditBtn: { position: 'absolute', right: 6, bottom: 4 },
  credit: { fontSize: 11, color: '#fff', backgroundColor: 'rgba(0,0,0,.65)', paddingHorizontal: 5, paddingVertical: 1, borderRadius: 3 },
  card: {
    flex: 1,
    backgroundColor: colors.bg,
    borderRadius: 18,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  art: { alignItems: 'center', justifyContent: 'center' },
  emoji: { fontSize: 56 },
  more: { color: colors.link, fontSize: 13, fontWeight: '700', marginRight: 14 },
  textFoot: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginTop: 2 },
  textCredit: { color: colors.muted, fontSize: 12 },
  chips: { marginTop: 6, color: colors.text, fontSize: 13, fontWeight: '600' },
  badges: { position: 'absolute', top: 10, left: 10, flexDirection: 'row', flexWrap: 'wrap' },
  badge: { backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, marginRight: 6, marginBottom: 6 },
  badgeText: { color: '#fff', fontSize: 12, fontWeight: '600' },
  body: { padding: 16, flex: 1, overflow: 'hidden' },
  name: { fontSize: 22, fontWeight: '800', color: colors.text },
  categories: { marginTop: 2, color: colors.primary, fontWeight: '600' },
  desc: { marginTop: 8, fontSize: 15, lineHeight: 21, color: colors.text },
  facts: { flexDirection: 'row', marginTop: 12, flexWrap: 'wrap' },
  fact: { marginRight: 18, marginBottom: 6 },
  factLabel: { fontSize: 11, color: colors.muted, textTransform: 'uppercase', letterSpacing: 0.5 },
  factValue: { fontSize: 14, fontWeight: '600', color: colors.text },
  meta: { marginTop: 4, color: colors.muted, fontSize: 13 },
});
