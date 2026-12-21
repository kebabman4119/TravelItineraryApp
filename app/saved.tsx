/**
 * Saved days: every day you've planned, kept on this device so it works offline. Coming up
 * first, then past days. Tap one to reopen it in its tabs.
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, View } from 'react-native';

import { dayLabel } from '../src/components/DayPicker';
import { useInsets } from '../src/components/Hero';
import { Icon } from '../src/components/Icon';
import { Text } from '../src/components/Text';
import { colors, fonts, radius, shadow, space } from '../src/components/theme';
import { Centered, focusRing, Screen } from '../src/components/ui';
import { cityPhoto } from '../src/data/cityPhotos';
import { splitSavedDays, type SavedDay } from '../src/core/savedDays';
import { nowInZone } from '../src/core/time';
import { tripKey } from '../src/services/storage';
import { useTrip } from '../src/state/TripContext';
import { PrimaryButton } from '../src/components/PrimaryButton';

export default function SavedDays() {
  const trip = useTrip();
  const insets = useInsets();
  const [opening, setOpening] = useState<string>();
  const [error, setError] = useState<string>();
  if (!trip.ready) {
    return (
      <Centered>
        <ActivityIndicator />
      </Centered>
    );
  }
  const today = nowInZone(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC').date;
  const { upcoming, past } = splitSavedDays(trip.savedDays, today);
  const current = trip.settings ? tripKey(trip.settings) : undefined;

  const open = async (d: SavedDay) => {
    setError(undefined);
    if (d.key !== current) {
      setOpening(d.key);
      try {
        await trip.openSavedDay(d.key);
      } catch (e) {
        setError(`Couldn't open ${d.cityName}: ${(e as Error).message || 'unknown error'}.`);
        setOpening(undefined);
        return;
      }
      setOpening(undefined);
    }
    router.navigate('/plan');
  };

  return (
    <Screen contentStyle={{ paddingTop: insets.top + space.lg }}>
      <Text style={styles.title} accessibilityRole="header">
        Saved days
      </Text>
      <Text style={styles.sub}>Every day you plan is kept on this phone, so it works offline.</Text>
      {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}

      {!trip.savedDays.length ? (
        <View style={styles.empty}>
          <Icon name="bookmark" size={28} color={colors.muted} />
          <Text style={styles.emptyText}>No saved days yet. Plan a day and it shows up here.</Text>
          <PrimaryButton title="Plan a day" onPress={() => router.navigate('/')} />
        </View>
      ) : null}

      {upcoming.length ? <Text style={styles.label}>Coming up</Text> : null}
      {upcoming.map((d, i) => (
        <DayCard key={d.key} day={d} today={today} big={i === 0} current={d.key === current} busy={opening === d.key} onOpen={() => open(d)} onDelete={() => trip.deleteSavedDay(d.key)} />
      ))}
      {past.length ? <Text style={[styles.label, { marginTop: space.lg }]}>Past</Text> : null}
      {past.map((d) => (
        <DayCard key={d.key} day={d} today={today} current={d.key === current} busy={opening === d.key} onOpen={() => open(d)} onDelete={() => trip.deleteSavedDay(d.key)} past />
      ))}
    </Screen>
  );
}

function DayCard({
  day,
  today,
  big,
  past,
  current,
  busy,
  onOpen,
  onDelete,
}: {
  day: SavedDay;
  today: string;
  big?: boolean;
  past?: boolean;
  current: boolean;
  busy: boolean;
  onOpen: () => void;
  onDelete: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const photo = day.photoUrl ?? cityPhoto(day.cityName)?.uri;
  const h = Number(day.settings.startTime.slice(0, 2));
  const part = h < 11 ? 'morning' : h < 16 ? 'afternoon' : h < 21 ? 'evening' : 'night';
  const title = `Your ${part} in ${day.cityName}`;
  const meta = `${dayLabel(day.settings.date, today)} · ${day.settings.startTime}–${day.endsAt} · ${day.stopCount} stop${day.stopCount === 1 ? '' : 's'}`;
  return (
    <View style={[styles.card, past && { opacity: 0.9 }]}>
      <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`${title}. ${meta}. Open`} style={(state) => [focusRing(state)]}>
        {big && photo ? <Image source={{ uri: photo }} style={styles.cover} resizeMode="cover" accessibilityIgnoresInvertColors /> : null}
        <View style={styles.row}>
          {!big ? (
            photo ? (
              <Image source={{ uri: photo }} style={[styles.thumb, past && { opacity: 0.8 }]} resizeMode="cover" accessibilityIgnoresInvertColors />
            ) : (
              <View style={[styles.thumb, { backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' }]}>
                <Icon name="map" size={20} color={colors.muted} />
              </View>
            )
          ) : null}
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>{title}</Text>
            <Text style={styles.cardMeta}>{meta}</Text>
            {current ? <Text style={styles.current}>Open now</Text> : null}
          </View>
          {busy ? <ActivityIndicator /> : <Icon name="chevron-right" size={20} color={colors.muted} />}
        </View>
      </Pressable>
      <View style={styles.actions}>
        {confirm ? (
          <>
            <Text style={styles.confirmText}>Delete this day?</Text>
            <Pressable onPress={() => setConfirm(false)} accessibilityRole="button" hitSlop={6} style={(state) => [styles.action, focusRing(state)]}>
              <Text style={styles.actionText}>Keep</Text>
            </Pressable>
            <Pressable onPress={onDelete} accessibilityRole="button" accessibilityLabel={`Delete ${title}`} hitSlop={6} style={(state) => [styles.action, focusRing(state)]}>
              <Text style={[styles.actionText, { color: colors.dangerText }]}>Delete</Text>
            </Pressable>
          </>
        ) : (
          <Pressable onPress={() => setConfirm(true)} accessibilityRole="button" accessibilityLabel={`Delete ${title}…`} hitSlop={6} style={(state) => [styles.action, focusRing(state)]}>
            <Icon name="trash-2" size={14} color={colors.muted} />
            <Text style={styles.actionText}>Delete</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  title: { fontFamily: fonts.display, fontSize: 30, lineHeight: 36, letterSpacing: -0.6, color: colors.text },
  sub: { fontSize: 14, color: colors.muted, marginTop: 4, marginBottom: space.lg },
  error: { color: colors.dangerText, fontSize: 14, marginBottom: space.md },
  label: { fontSize: 12, fontFamily: fonts.bold, color: colors.muted, letterSpacing: 0.6, textTransform: 'uppercase', marginBottom: space.sm },
  empty: { alignItems: 'center', gap: space.md, paddingVertical: space.xxl },
  emptyText: { fontSize: 15, color: colors.muted, textAlign: 'center', maxWidth: 280 },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, marginBottom: space.md, overflow: 'hidden', ...shadow.card },
  cover: { height: 130, width: '100%' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md },
  thumb: { width: 52, height: 52, borderRadius: radius.sm },
  cardTitle: { fontSize: 15.5, fontWeight: '700', color: colors.text },
  cardMeta: { fontSize: 12.5, color: colors.muted, marginTop: 2 },
  current: { fontSize: 11.5, fontFamily: fonts.bold, color: colors.primary, marginTop: 4, letterSpacing: 0.4, textTransform: 'uppercase' },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: space.md, paddingHorizontal: space.md, paddingBottom: space.sm, marginTop: -space.sm },
  confirmText: { fontSize: 13, color: colors.text, flex: 1 },
  action: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32 },
  actionText: { fontSize: 13, fontWeight: '600', color: colors.muted },
});
