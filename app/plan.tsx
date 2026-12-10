/**
 * "Build my day": the generated itinerary as a simple timeline, with caution
 * badges along the route, warnings, a "didn't fit" list with swap-in, and
 * remove. Stage (d) adds the map; stage (e) adds offline caching and the
 * live deadline countdown.
 */
import { router } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { CAUTION_STYLE, CautionBadge, CONDITIONS_DISCLAIMER } from '../src/components/CautionBadge';
import { PrimaryButton } from '../src/components/PrimaryButton';
import { RouteMap } from '../src/components/RouteMap';
import { CATEGORY_STYLE, colors } from '../src/components/theme';
import { buildMapHtml, itineraryMapData } from '../src/core/mapHtml';
import { formatDuration, fromMinutes, toMinutes } from '../src/core/time';
import type { DidNotFit, ItineraryWarning, NeighborhoodProperties, RouteLeg } from '../src/core/types';
import { config } from '../src/services/config';
import { useTrip } from '../src/state/TripContext';

const REASON_TEXT: Record<DidNotFit['reason'], string> = {
  'not-enough-time': 'Not enough time',
  'closed-during-window': 'Closed during your time window',
  'no-safe-route': 'Only reachable through a flagged area',
  'removed-by-user': 'You removed it',
};

const WARNING_STYLE: Partial<Record<ItineraryWarning['code'], 'bad' | 'warn' | 'info'>> = {
  'deadline-unreachable': 'bad',
  'dropped-must-do': 'bad',
  'no-safe-route': 'warn',
  'tight-deadline': 'warn',
  'elevated-caution-on-route': 'warn',
  'no-meal-stop': 'info',
  'rain-forecast': 'info',
};

export default function Plan() {
  const trip = useTrip();
  const { settings, byId, data, buildPlan } = trip;
  const plan = useMemo(() => buildPlan(), [buildPlan]);
  const mapHtml = useMemo(
    () => (plan && data ? buildMapHtml(itineraryMapData(plan, byId, data.neighborhoods.features), { styleUrl: config.mapStyleUrl, tileUrl: config.mapTileUrl }) : ''),
    [plan, data, byId],
  );

  if (!settings || !plan || !data) {
    return (
      <View style={styles.center}>
        <PrimaryButton title="Set up a trip" onPress={() => router.replace('/')} />
      </View>
    );
  }

  const nb = (id?: string) =>
    id ? data.neighborhoods.features.find((f) => f.properties.id === id)?.properties : undefined;
  const deadline = settings.deadline;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Text style={styles.title}>Your day in {data.destination.name}</Text>
      <Text style={styles.sub}>
        {settings.startTime}–{plan.endsAt} · {plan.stops.length} stop{plan.stops.length === 1 ? '' : 's'}
        {deadline
          ? ` · back at ${deadline.returnPointName} by ${fromMinutes(toMinutes(deadline.at) - deadline.bufferMinutes)} (${deadline.bufferMinutes} min before your ${deadline.kind})`
          : ''}
      </Text>
      <Text style={styles.small}>
        Sunset {fromMinutes(plan.sunsetMinutes)} · {plan.slackMinutes} min to spare · times are estimates
      </Text>

      {plan.warnings.map((w, i) => (
        <View key={i} style={[styles.warning, styles[WARNING_STYLE[w.code] ?? 'info']]}>
          <Text style={styles.warningText}>{w.message}</Text>
        </View>
      ))}

      {plan.stops.length ? (
        <View style={{ marginTop: 14 }}>
          <RouteMap html={mapHtml} height={380} />
          <Text style={styles.small}>Tap a number for the stop, or a shaded area to learn what the neighborhood is like.</Text>
        </View>
      ) : null}

      <View style={styles.timeline}>
        <Row time={settings.startTime} title={`Start at ${settings.startPointName}`} dot={colors.text} />
        {plan.stops.map((st) => {
          const a = byId.get(st.attractionId)!;
          const area = nb(a.neighborhoodId);
          const cat = CATEGORY_STYLE[a.categories[0]];
          return (
            <View key={st.attractionId}>
              <Leg leg={st.legIn} nb={nb} />
              <View style={styles.stop}>
                <Text style={styles.time}>{st.start}</Text>
                <View style={[styles.dotBig, { backgroundColor: cat.color }]}>
                  <Text style={{ fontSize: 16 }}>{cat.emoji}</Text>
                </View>
                <View style={styles.stopBody}>
                  <Text style={styles.stopName}>
                    {st.mustDo ? '★ ' : ''}
                    {a.name}
                  </Text>
                  <Text style={styles.stopMeta}>
                    Spend {formatDuration(st.visitMinutes)} · leave {st.depart}
                    {st.isMealStop ? ' · 🍽 meal stop' : ''}
                    {st.suggested ? ' · suggested' : ''}
                  </Text>
                  {st.waitMinutes > 0 ? (
                    <Text style={styles.stopMeta}>
                      Arrive {st.arrive}, opens {st.start} (wait {formatDuration(st.waitMinutes)})
                    </Text>
                  ) : null}
                  {area ? <CautionBadge neighborhood={area} compact /> : null}
                  <Pressable
                    onPress={() => trip.removeStop(st.attractionId)}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${a.name}`}
                    style={styles.linkBtn}
                  >
                    <Text style={styles.link}>Remove</Text>
                  </Pressable>
                </View>
              </View>
            </View>
          );
        })}
        {plan.returnLeg && deadline ? (
          <>
            <Leg leg={plan.returnLeg} nb={nb} />
            <Row time={plan.endsAt} title={`Back at ${deadline.returnPointName}`} dot={colors.primary} />
          </>
        ) : plan.stops.length ? (
          <Row time={plan.endsAt} title="Done. The rest of your time is free." dot="#999" />
        ) : null}
      </View>

      {plan.didNotFit.length ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Didn't fit ({plan.didNotFit.length})</Text>
          <Text style={styles.small}>
            Everything you liked is either in your plan or listed here. Swap one in and the lowest-ranked stop makes room.
          </Text>
          {plan.didNotFit.map((d) => {
            const a = byId.get(d.attractionId)!;
            return (
              <View key={d.attractionId} style={styles.dnf}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.stopName}>
                    {d.mustDo ? '★ ' : ''}
                    {a.name}
                  </Text>
                  <Text style={styles.stopMeta}>
                    {REASON_TEXT[d.reason]} · ~{formatDuration(a.visitMinutes.typical)}
                  </Text>
                </View>
                {d.reason === 'removed-by-user' ? (
                  <SmallButton title="Add back" onPress={() => trip.restoreStop(d.attractionId)} />
                ) : d.reason === 'not-enough-time' ? (
                  <SmallButton title="Swap in" onPress={() => trip.swapIn(d.attractionId)} />
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}

      <Text style={[styles.small, { marginTop: 16 }]}>{CONDITIONS_DISCLAIMER}</Text>
      <View style={{ height: 12 }} />
      <PrimaryButton title="Keep swiping" variant="outline" onPress={() => router.back()} />
    </ScrollView>
  );
}

function Row({ time, title, dot }: { time: string; title: string; dot: string }) {
  return (
    <View style={styles.stop}>
      <Text style={styles.time}>{time}</Text>
      <View style={[styles.dotSmall, { backgroundColor: dot }]} />
      <Text style={[styles.stopName, { flex: 1 }]}>{title}</Text>
    </View>
  );
}

function Leg({ leg, nb }: { leg: RouteLeg; nb: (id?: string) => NeighborhoodProperties | undefined }) {
  const icon = leg.mode === 'walk' ? '🚶' : '🚕';
  const label = leg.mode === 'walk' ? 'Walk' : 'Transit/taxi';
  const via = (leg.viaNeighborhoodIds ?? []).map((id) => nb(id)).filter((p): p is NeighborhoodProperties => !!p);
  return (
    <View style={styles.leg}>
      <View style={styles.legLine} />
      <View style={{ flex: 1 }}>
        <Text style={styles.legText}>
          {icon} {label} {formatDuration(leg.durationMinutes)} · {(leg.distanceMeters / 1000).toFixed(1)} km
        </Text>
        {via.length ? (
          <View style={styles.viaRow}>
            <Text style={styles.legSub}>via </Text>
            {via.map((p) => {
              const c = CAUTION_STYLE[p.cautionLevel];
              return (
                <View key={p.id} style={[styles.viaChip, { backgroundColor: c.bg }]} accessibilityLabel={`${p.name}, ${c.label}`}>
                  <View style={[styles.viaDot, { backgroundColor: c.dot }]} />
                  <Text style={[styles.legSub, { color: c.fg }]}>{p.name}</Text>
                </View>
              );
            })}
          </View>
        ) : null}
        {leg.note ? <Text style={[styles.legSub, leg.blocked ? { color: colors.nope } : null]}>{leg.note}</Text> : null}
      </View>
    </View>
  );
}

function SmallButton({ title, onPress }: { title: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.smallBtn} accessibilityRole="button">
      <Text style={styles.smallBtnText}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, paddingBottom: 40, maxWidth: 640, width: '100%', alignSelf: 'center' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  title: { fontSize: 24, fontWeight: '800', color: colors.text },
  sub: { color: colors.text, marginTop: 4 },
  small: { color: colors.muted, fontSize: 12, marginTop: 4 },
  warning: { borderRadius: 10, padding: 10, marginTop: 10 },
  bad: { backgroundColor: colors.dangerBg },
  warn: { backgroundColor: colors.warnBg },
  info: { backgroundColor: colors.surface },
  warningText: { color: colors.text, fontSize: 13 },
  timeline: { marginTop: 16 },
  stop: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 6 },
  time: { width: 50, fontWeight: '700', color: colors.text, paddingTop: 6 },
  dotSmall: { width: 12, height: 12, borderRadius: 6, marginTop: 9, marginLeft: 10, marginRight: 20 },
  dotBig: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  stopBody: { flex: 1 },
  stopName: { fontSize: 16, fontWeight: '700', color: colors.text, paddingTop: 5 },
  stopMeta: { color: colors.muted, fontSize: 13, marginTop: 2 },
  linkBtn: { alignSelf: 'flex-start', marginTop: 4 },
  link: { color: colors.nope, fontSize: 13 },
  leg: { flexDirection: 'row', paddingLeft: 50 },
  legLine: { width: 2, backgroundColor: colors.border, marginLeft: 15, marginRight: 17, minHeight: 34 },
  legText: { color: colors.text, fontSize: 13, paddingVertical: 4 },
  legSub: { color: colors.muted, fontSize: 12 },
  viaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginBottom: 4 },
  viaChip: { flexDirection: 'row', alignItems: 'center', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, marginRight: 4, marginBottom: 2 },
  viaDot: { width: 6, height: 6, borderRadius: 3, marginRight: 4 },
  section: { marginTop: 20 },
  sectionTitle: { fontSize: 18, fontWeight: '800', color: colors.text },
  dnf: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  smallBtn: { borderWidth: 1.5, borderColor: colors.primary, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  smallBtnText: { color: colors.primary, fontWeight: '700', fontSize: 13 },
});
