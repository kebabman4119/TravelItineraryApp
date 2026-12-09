/**
 * Stage (b) placeholder for the itinerary. Shows what the generator will get:
 * must-dos first, then likes by score. Stage (c) replaces this with the timed,
 * ordered schedule; stage (d) adds the map and timeline.
 */
import { router } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { PrimaryButton } from '../src/components/PrimaryButton';
import { CATEGORY_STYLE, colors } from '../src/components/theme';
import { mustDoIds, scoreAttraction, scoreContextFrom } from '../src/core/scoring';
import { formatDuration, fromMinutes, toMinutes, windowMinutes } from '../src/core/time';
import { useTrip } from '../src/state/TripContext';

export default function Plan() {
  const { settings, profile, byId, rain } = useTrip();
  if (!settings) return null;

  const must = new Set(mustDoIds(profile));
  const ctx = scoreContextFrom(settings, rain.rainExpected);
  const liked = profile.swipes
    .filter((s) => s.decision !== 'dislike')
    .map((s) => byId.get(s.attractionId))
    .filter((a): a is NonNullable<typeof a> => !!a)
    .map((a) => ({ a, must: must.has(a.id), score: scoreAttraction(profile, a, ctx).total }))
    .sort((x, y) => Number(y.must) - Number(x.must) || y.score - x.score);

  const minutes = windowMinutes(settings);
  const end = fromMinutes(toMinutes(settings.startTime) + minutes);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Text style={styles.title}>Your picks</Text>
      <Text style={styles.sub}>
        {settings.startTime}–{end} · {formatDuration(minutes)} from {settings.startPointName}
        {settings.deadline ? ` · back at ${settings.deadline.returnPointName} by ${settings.deadline.at}` : ''}
      </Text>
      <View style={styles.notice}>
        <Text style={styles.noticeText}>
          The timed, walkable itinerary is built in the next stage. Every place you liked goes into it: must-dos
          first, then your other likes, best match first. Anything that can't fit your time window will be listed
          as "didn't fit" with a one-tap swap, never silently dropped.
        </Text>
      </View>
      {liked.map(({ a, must: isMust }) => (
        <View key={a.id} style={styles.row}>
          <Text style={styles.emoji}>{CATEGORY_STYLE[a.categories[0]].emoji}</Text>
          <View style={{ flex: 1 }}>
            <Text style={styles.name}>
              {isMust ? '★ ' : ''}
              {a.name}
            </Text>
            <Text style={styles.meta}>~{formatDuration(a.visitMinutes.typical)}</Text>
          </View>
        </View>
      ))}
      <View style={{ height: 16 }} />
      <PrimaryButton title="Keep swiping" variant="outline" onPress={() => router.back()} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, maxWidth: 640, width: '100%', alignSelf: 'center' },
  title: { fontSize: 26, fontWeight: '800', color: colors.text },
  sub: { color: colors.muted, marginTop: 4 },
  notice: { backgroundColor: colors.warnBg, padding: 12, borderRadius: 10, marginVertical: 14 },
  noticeText: { color: colors.warnText, fontSize: 13 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  emoji: { fontSize: 26, width: 44 },
  name: { fontSize: 16, fontWeight: '600', color: colors.text },
  meta: { color: colors.muted, fontSize: 13 },
});
