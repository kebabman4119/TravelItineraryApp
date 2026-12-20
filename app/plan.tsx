/**
 * "Build my day": the generated itinerary as a simple timeline, with caution
 * badges along the route, warnings, a "didn't fit" list with swap-in, and
 * remove. Stage (d) adds the map; stage (e) adds live mode (countdown,
 * ticking off stops, behind-schedule warnings) and the offline status line.
 */
import { useNetInfo } from '@react-native-community/netinfo';
import { router } from 'expo-router';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, Image, Linking, Platform, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../src/components/Text';

import { CautionBadge, cautionStyle, CONDITIONS_DISCLAIMER, UNKNOWN_DISCLAIMER } from '../src/components/CautionBadge';
import { AdvisoryNote } from '../src/components/AdvisoryNote';
import { EnrichmentNote } from '../src/components/EnrichmentNote';
import { LivePanel } from '../src/components/LivePanel';
import { PrimaryButton } from '../src/components/PrimaryButton';
import { RouteMap } from '../src/components/RouteMap';
import { cityPhoto } from '../src/data/cityPhotos';
import { FloatingBar, useInsets } from '../src/components/Hero';
import { LinearGradient } from 'expo-linear-gradient';
import { Icon, type IconName } from '../src/components/Icon';
import { PlaceArt } from '../src/components/PlaceArt';
import { CATEGORY_STYLE, colors, fonts, radius, space } from '../src/components/theme';
import { Centered, ChipButton, Notice, Screen, SectionTitle, Toast, focusRing, type Tone } from '../src/components/ui';
import { endPointOf } from '../src/core/endPoint';
import { directionsUrl, googleMapsLinks } from '../src/core/googleMaps';
import { liveStatus } from '../src/core/live';
import { MEAL_LABEL } from '../src/core/meals';
import { placeCheck, type PlaceCheck } from '../src/core/placeCheck';
import { itineraryMapData } from '../src/core/mapHtml';
import { formatDuration, fromMinutes, toMinutes } from '../src/core/time';
import { modeWord, segmentHead, transitKey } from '../src/core/transitRides';
import { RIDE_COLOR } from '../src/core/mapHtml';
import type { DidNotFit, ItineraryWarning, NeighborhoodProperties, RideSegment, RouteLeg, TransitRide, TransitVehicle } from '../src/core/types';
import { StopNotes } from '../src/components/StopNotes';
import { estimateDayCost, formatEstimate, planBudgetStatus } from '../src/core/dayCost';
import { buildTimeline, formatMoney, noteIsEmpty } from '../src/core/tripExtras';
import { config } from '../src/services/config';
import { shareTrip } from '../src/services/shareTrip';
import { useExtras } from '../src/state/ExtrasContext';
import { useTrip } from '../src/state/TripContext';
import { useLiveClock } from '../src/state/useLiveClock';
import { useStreetRoutes } from '../src/state/useStreetRoutes';
import { useTransitRides, type RideLookup } from '../src/state/useTransitRides';

const REASON_TEXT: Record<DidNotFit['reason'], string> = {
  'not-enough-time': 'Not enough time',
  'closed-during-window': 'Closed during your time window',
  'closed-at-that-time': 'Would be closed when you got there in your order',
  'no-safe-route': 'Only reachable through a flagged area',
  'removed-by-user': 'You removed it',
};

const WARNING_STYLE: Partial<Record<ItineraryWarning['code'], Tone>> = {
  'deadline-unreachable': 'danger',
  'dropped-must-do': 'danger',
  'no-safe-route': 'warn',
  'tight-deadline': 'warn',
  'elevated-caution-on-route': 'warn',
  'no-meal-stop': 'info',
  'rain-forecast': 'info',
};

export default function Plan() {
  const trip = useTrip();
  const { settings, byId, data, plan } = trip;
  const [toast, setToastState] = useState<{ text: string; undo?: boolean }>();
  const setToast = (text: string, undo = true) => setToastState({ text, undo });
  const dismissToast = useCallback(() => setToastState(undefined), []);
  const mapData = useMemo(
    () => (plan && data ? itineraryMapData(plan, byId, data.neighborhoods.features, data.neighborhoods.metadata.sampleData) : undefined),
    [plan, data, byId],
  );
  const clock = useLiveClock(data?.destination.timeZone);
  const live = useMemo(() => (plan ? liveStatus(plan, trip.doneIds, clock.now) : undefined), [plan, trip.doneIds, clock.now]);
  const net = useNetInfo();
  const street = useStreetRoutes(plan, trip.streetLegs, trip.addStreetLegs);
  const transit = useTransitRides(plan, trip.transitRides, trip.addTransitRides);
  const ex = useExtras();
  const [openNotes, setOpenNotes] = useState<string[]>([]);
  // The one stop whose details and options (notes, move, swap, remove) are open. Closed by default to keep the day calm.
  const [openStop, setOpenStop] = useState<string>();
  const toggleIn = (list: string[], id: string) => (list.includes(id) ? list.filter((i) => i !== id) : [...list, id]);
  // The stop whose "swap for…" choices are showing, and the "didn't fit" place whose "swap in for…" choices are.
  const [swapFor, setSwapFor] = useState<string>();
  const [swapInFor, setSwapInFor] = useState<string>();
  const [moreOpen, setMoreOpen] = useState(false);

  if (!trip.ready || (settings && !data)) {
    return (
      <Centered>
        <ActivityIndicator />
        <Text style={[styles.small, { marginTop: space.md }]}>{settings ? 'Loading your day…' : 'Loading…'}</Text>
      </Centered>
    );
  }
  if (!settings || !plan || !data || !mapData || !live) {
    return (
      <Centered>
        <Text style={[styles.sub, { marginBottom: space.lg, textAlign: 'center' }]}>No trip yet. Set one up to see your day.</Text>
        <PrimaryButton title="Set up a trip" onPress={() => router.replace('/')} />
      </Centered>
    );
  }

  const nb = (id?: string) =>
    id ? data.neighborhoods.features.find((f) => f.properties.id === id)?.properties : undefined;
  const deadline = settings.deadline;
  const endPoint = endPointOf(settings);
  const reservations = buildTimeline(plan, ex.extras.reservations).flatMap((e) => (e.kind === 'reservation' ? [e] : []));
  // Each reservation sits before the first stop that starts after it; later ones go at the end.
  const resBefore = (idx: number) =>
    reservations.filter((r) => {
      const first = plan.stops.findIndex((st) => toMinutes(st.arrive) > r.at);
      return (first === -1 ? plan.stops.length : first) === idx;
    });
  const spent = ex.extras.expenses.reduce((n, e) => n + e.amountCents, 0);
  const money = (c: number) => formatEstimate(c, ex.extras.currency);
  const cost = estimateDayCost(plan, byId, ex.extras.currency);
  const costStatus = planBudgetStatus(cost, ex.extras.budgetCents);

  return (
    <Screen
      overlay={
        <>
          <FloatingBar back />
          <Toast message={toast?.text} actionLabel={toast?.undo ? 'Undo' : undefined} onAction={() => trip.undoEdit()} onDismiss={dismissToast} />
        </>
      }
    >
      <PhotoStrip
        photos={stripPhotos(plan.stops.map((st) => byId.get(st.attractionId)), data.destination.name)}
        kicker={`${dayName(settings.date)} · ${settings.startTime}–${plan.endsAt} · ${plan.stops.length} stop${plan.stops.length === 1 ? '' : 's'}`}
        title={`Your ${dayPart(settings.startTime)} in ${data.destination.name}`}
      />
      {deadline ? (
        <Text style={styles.sub}>
          Back at {deadline.returnPointName} by {fromMinutes(toMinutes(deadline.at) - deadline.bufferMinutes)} ({deadline.bufferMinutes} min before your {deadline.kind}).
        </Text>
      ) : null}
      <View style={styles.stats}>
        <Stat icon="footprints" label="Walking" value={walkSummary(plan)} />
        <Stat icon="hourglass" label="To spare" value={`${plan.slackMinutes} min`} />
        <Stat icon="wallet" label="Est. cost" value={money(cost.totalCents)} />
      </View>
      {costStatus.state === 'over' || costStatus.state === 'near' ? (
        <Notice tone={costStatus.state === 'over' ? 'danger' : 'warn'} alert={costStatus.state === 'over'}>
          {costStatus.state === 'over'
            ? `This plan costs about ${money(cost.totalCents)}, ${money(-costStatus.remaining)} over your ${money(costStatus.budget)} budget. `
            : `This plan costs about ${money(cost.totalCents)}, close to your ${money(costStatus.budget)} budget. `}
          {cheaperTip(cost)}
        </Notice>
      ) : null}
      <LivePanel
        plan={plan}
        status={live}
        clock={clock}
        nameOf={(id) => byId.get(id)?.name ?? id}
        onSkip={(ids) => {
          trip.skipStops(plan, ids);
          setToast(`Skipped ${ids.map((id) => byId.get(id)?.name ?? id).join(' and ')}. Find them under "Didn't fit" to add back.`);
        }}
      />
      <View style={styles.actions}>
        <SmallButton
          icon="share"
          title={Platform.OS === 'web' ? 'Save to share' : 'Share'}
          a11y={Platform.OS === 'web' ? 'Save a page you can share' : 'Share plan'}
          onPress={async () => {
            const r = await shareTrip({ plan, byId, cityName: data.destination.name, extras: ex.extras });
            setToast(r.ok ? (r.how === 'file' ? 'Saved a page you can send to anyone. It opens in any browser, even offline.' : 'Shared.') : r.reason, false);
          }}
        />
        <SmallButton
          icon={moreOpen ? 'chevron-up' : 'chevron-down'}
          title="More"
          a11y={moreOpen ? 'Hide budget and reservations' : 'More: budget and reservations'}
          onPress={() => setMoreOpen((v) => !v)}
        />
      </View>
      {moreOpen ? (
        <View style={styles.actions}>
          <SmallButton icon="wallet" title={`Budget${spent ? ` · ${formatMoney(spent, ex.extras.currency)}` : ''}`} onPress={() => router.push('/budget')} />
          <SmallButton icon="ticket" title={`Reservations${ex.extras.reservations.length ? ` (${ex.extras.reservations.length})` : ''}`} onPress={() => router.push('/reservations')} />
        </View>
      ) : null}
      {trip.manualOrder ? (
        <View style={styles.orderBar}>
          <Text style={styles.orderText}>Using your order.</Text>
          <Pressable onPress={trip.resetOrder} accessibilityRole="button" style={(state) => [{ minHeight: 44, justifyContent: 'center' }, focusRing(state)]}>
            <Text style={styles.orderLink}>Reset to suggested order</Text>
          </Pressable>
        </View>
      ) : null}
      {net.isConnected === false || trip.saveFailed ? (
        <Notice tone="warn">
          {net.isConnected === false
            ? 'Offline. Your plan, attraction details, weather and map data are saved on this device.'
            : 'Couldn’t save this plan for offline use (device storage may be full).'}
          {trip.usingCachedData ? ' Using the last saved copy of this city’s data.' : ''}
        </Notice>
      ) : (
        <Text style={styles.small}>
          Times are estimates.{trip.savedAt ? ' Saved on this device for offline use.' : ''}
          {trip.usingCachedData ? ' Using the last saved copy of this city’s data.' : ''}
        </Text>
      )}
      <EnrichmentNote />
      {plan.warnings.map((w, i) => (
        <Notice key={i} tone={WARNING_STYLE[w.code] ?? 'info'}>
          {w.message}
        </Notice>
      ))}

      {plan.stops.length ? (
        <View>
          <SectionTitle>Map</SectionTitle>
          <RouteMap data={mapData} source={{ styleUrl: config.mapStyleUrl, tileUrl: config.mapTileUrl }} height={380} />
          <Text style={styles.small}>Tap a number for a stop, or a shaded area for its neighborhood. Move the map with two fingers.</Text>
          <StreetRouteNote status={street.status} streets={streetWalkCount(plan)} onRetry={street.retry} />
          <TransitRideNote status={transit.status} plan={plan} onRetry={transit.retry} />
          <GoogleMapsButton links={googleMapsLinks(plan, byId)} />
          <Text style={styles.small}>
            Google Maps gives turn-by-turn directions but doesn't know about flagged areas, so its route may differ from ours.
          </Text>
        </View>
      ) : null}

      <SectionTitle>Schedule</SectionTitle>
      <View style={styles.timeline}>
        <Row time={settings.startTime} title={`Start at ${settings.startPointName}`} dot={colors.text} />
        {plan.stops.map((st, idx) => {
          const a = byId.get(st.attractionId);
          if (!a) return null;
          const area = nb(a.neighborhoodId);
          const cat = CATEGORY_STYLE[a.categories[0]];
          const isDone = trip.doneIds.includes(st.attractionId);
          const isCurrent = live.phase === 'in-progress' && live.currentIndex === idx;
          const isOpen = openStop === st.attractionId;
          const check = placeCheck(a, settings.date);
          const note = ex.noteFor(st.attractionId);
          // At most one quiet line under the name, for the one thing worth knowing before you tap.
          const caution = area ? cautionStyle(area) : undefined;
          const flag =
            area && (area.visitorStatus === 'avoid' || area.visitorStatus === 'avoid-after-dark' || area.cautionLevel === 'high' || area.cautionLevel === 'elevated')
              ? { text: `${caution!.label}${area.visitorStatus === 'avoid-after-dark' ? ' · avoid after dark' : ''}`, color: caution!.fg }
              : !noteIsEmpty(note)
                ? { text: `Note: ${note.text.trim() || 'links and checklist'}`, color: colors.muted }
                : check && /not listed/i.test(check.text)
                  ? { text: 'Hours not listed', color: colors.warnText }
                  : undefined;
          return (
            <View key={st.attractionId}>
              {resBefore(idx).map((r) => <ReservationRow key={r.reservation.id} entry={r} nameOf={(id) => byId.get(id)?.name ?? id} />)}
              <Leg leg={st.legIn} nb={nb} lookup={transit.lookup} />
              <View style={[styles.stop, isCurrent && styles.current, isDone && { opacity: 0.55 }]}>
                <Text style={styles.time}>{st.arrive}</Text>
                <View style={styles.stopCard}>
                  {/* The row itself: photo, name, one line of times. One tap opens everything else. */}
                  <Pressable
                    onPress={() => {
                      setOpenStop((cur) => (cur === st.attractionId ? undefined : st.attractionId));
                      setSwapFor(undefined);
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: isOpen }}
                    accessibilityLabel={`${a.name}, ${st.arrive} to ${st.depart}. ${isOpen ? 'Hide' : 'Show'} details and options.`}
                    style={(state) => [styles.stopHead, focusRing(state)]}
                  >
                    <View style={[styles.thumb, { backgroundColor: cat.color }]}>
                      {a.photoUrl ? (
                        <Image source={{ uri: a.photoUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors />
                      ) : (
                        <PlaceArt id={a.id} category={a.categories[0]} label={false} thumb />
                      )}
                    </View>
                    <View style={styles.stopBody}>
                      {st.meal ? (
                        <View style={styles.mealRow}>
                          <Icon name="utensils" size={12} color={colors.primary} />
                          <Text style={styles.mealTag}>{MEAL_LABEL[st.meal].toUpperCase()}</Text>
                        </View>
                      ) : null}
                      <Text style={styles.stopName}>
                        {st.mustDo ? '★ ' : ''}
                        {a.name}
                        {isCurrent ? <Text style={styles.nowTag}>  NOW</Text> : null}
                      </Text>
                      <Text style={styles.stopMeta}>
                        {st.waitMinutes > 0 ? `${st.meal ? `${MEAL_LABEL[st.meal]} at` : 'Opens'} ${st.start} · ` : ''}
                        {formatDuration(st.visitMinutes)} · leave {st.depart}
                      </Text>
                      {flag ? (
                        <View style={styles.flagRow}>
                          <View style={[styles.flagDot, { backgroundColor: flag.color }]} />
                          <Text style={[styles.flagText, { color: flag.color }]} numberOfLines={1}>
                            {flag.text}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                    {live.phase !== 'not-trip-day' ? (
                      <Pressable
                        onPress={() => trip.toggleDone(st.attractionId)}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: isDone }}
                        accessibilityLabel={`${a.name} done`}
                        hitSlop={6}
                        style={(state) => [styles.doneBox, isDone && styles.doneBoxOn, focusRing(state)]}
                      >
                        {isDone ? <Icon name="check" size={18} color="#fff" strokeWidth={3} /> : null}
                      </Pressable>
                    ) : (
                      <Icon name={isOpen ? 'chevron-up' : 'chevron-down'} size={20} color={colors.muted} style={{ marginTop: 6 }} />
                    )}
                  </Pressable>

                  {isOpen ? (
                    <View style={styles.stopMore}>
                      <Text style={styles.stopMeta}>
                        {st.waitMinutes > 0
                          ? st.meal
                            ? `${formatDuration(st.waitMinutes)} free before ${MEAL_LABEL[st.meal].toLowerCase()} at ${st.start}. `
                            : `Wait ${formatDuration(st.waitMinutes)} (opens ${st.start}). `
                          : ''}
                        Stay {formatDuration(st.visitMinutes)}
                        {st.spareMinutes ? ` + ${st.spareMinutes} min to spare` : ''}, leave {st.depart}.
                        {st.meal ? ` ${MEAL_LABEL[st.meal]} stop, at the usual local time.` : st.isMealStop ? ' Meal stop.' : ''}
                        {st.suggested ? ' Suggested by the app.' : ''}
                      </Text>
                      {area ? <CautionBadge neighborhood={area} compact /> : null}
                      <PlaceCheckLine check={check} name={a.name} />
                      {openNotes.includes(st.attractionId) ? <StopNotes attractionId={st.attractionId} name={a.name} /> : null}
                      <View style={styles.actionRow}>
                        <TextAction
                          icon="notebook-pen"
                          label={openNotes.includes(st.attractionId) ? 'Hide notes' : 'Notes'}
                          a11y={`Notes, links and checklist for ${a.name}`}
                          onPress={() => setOpenNotes((cur) => toggleIn(cur, st.attractionId))}
                        />
                        <TextAction
                          icon="arrow-up"
                          label="Earlier"
                          a11y={`Move ${a.name} earlier`}
                          disabled={idx === 0}
                          onPress={() => {
                            trip.moveStop(plan, st.attractionId, -1);
                            setToast(`Moved ${a.name} earlier. Anything that no longer fits moves to "Didn't fit".`);
                          }}
                        />
                        <TextAction
                          icon="arrow-down"
                          label="Later"
                          a11y={`Move ${a.name} later`}
                          disabled={idx === plan.stops.length - 1}
                          onPress={() => {
                            trip.moveStop(plan, st.attractionId, 1);
                            setToast(`Moved ${a.name} later. Anything that no longer fits moves to "Didn't fit".`);
                          }}
                        />
                        <TextAction
                          icon="repeat"
                          label="Swap"
                          a11y={swapFor === st.attractionId ? `Hide swap choices for ${a.name}` : `Choose what to swap ${a.name} for`}
                          expanded={swapFor === st.attractionId}
                          onPress={() => setSwapFor((cur) => (cur === st.attractionId ? undefined : st.attractionId))}
                        />
                        <TextAction
                          icon="x"
                          label="Remove"
                          a11y={`Remove ${a.name}`}
                          danger
                          onPress={() => {
                            trip.removeStop(st.attractionId);
                            setOpenStop(undefined);
                            setToast(`Removed ${a.name}. Find it under "Didn't fit" to add it back.`);
                          }}
                        />
                      </View>
                      {swapFor === st.attractionId ? (
                        <View style={styles.picker}>
                          <Text style={styles.pickerTitle}>Swap {a.name} for…</Text>
                          {(() => {
                            const options = trip.swapOptions(plan, st.attractionId);
                            if (!options.length) {
                              return <Text style={styles.small}>Nothing else fits right now. You can still remove this stop.</Text>;
                            }
                            return options.map((o, i) => {
                              const b = byId.get(o.attractionId);
                              if (!b) return null;
                              const showHead = i === 0 || options[i - 1].source !== o.source;
                              return (
                                <View key={o.attractionId}>
                                  {showHead ? (
                                    <Text style={styles.pickerHead}>{o.source === 'liked' ? 'You liked, didn’t fit' : 'New ideas nearby'}</Text>
                                  ) : null}
                                  <ChoiceRow
                                    name={b.name}
                                    meta={[
                                      CATEGORY_STYLE[b.categories[0]]?.label,
                                      `~${formatDuration(b.visitMinutes.typical)}`,
                                      o.km !== undefined ? `${o.km < 0.1 ? 'next door' : `${o.km.toFixed(1)} km away`}` : undefined,
                                    ].filter(Boolean).join(' · ')}
                                    action="Swap in"
                                    a11y={`Swap ${a.name} for ${b.name}`}
                                    onPress={() => {
                                      const name = trip.swapStop(plan, st.attractionId, o.attractionId);
                                      setSwapFor(undefined);
                                      setToast(`Swapped ${a.name} for ${name ?? b.name}. If it doesn't fit, it moves to "Didn't fit".`);
                                    }}
                                  />
                                </View>
                              );
                            });
                          })()}
                        </View>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              </View>
            </View>
          );
        })}
        {resBefore(plan.stops.length).map((r) => <ReservationRow key={r.reservation.id} entry={r} nameOf={(id) => byId.get(id)?.name ?? id} />)}
        {plan.returnLeg && endPoint ? (
          <>
            <Leg leg={plan.returnLeg} nb={nb} lookup={transit.lookup} />
            <Row time={plan.endsAt} title={`Back at ${endPoint.name}`} dot={endPoint.kind === 'deadline' ? colors.primary : colors.text} />
          </>
        ) : plan.stops.length ? (
          <Row time={plan.endsAt} title="Done. The rest of your time is free." dot="#999" />
        ) : null}
      </View>

      {plan.didNotFit.length ? (
        <View>
          <SectionTitle>Didn’t fit ({plan.didNotFit.length})</SectionTitle>
          <Text style={styles.small}>
            Everything you liked is either in your plan or listed here. Swap one in and pick which stop it replaces.
          </Text>
          {plan.didNotFit.map((d) => {
            const a = byId.get(d.attractionId);
            if (!a) return null;
            const picking = swapInFor === d.attractionId;
            return (
              <View key={d.attractionId}>
              <View style={styles.dnf}>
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
                  <SmallButton
                    title={picking ? 'Swap in ▴' : 'Swap in ▾'}
                    a11y={picking ? `Hide swap choices for ${a.name}` : `Choose which stop ${a.name} replaces`}
                    onPress={() => setSwapInFor((cur) => (cur === d.attractionId ? undefined : d.attractionId))}
                  />
                ) : null}
              </View>
              {picking ? (
                <View style={[styles.picker, { marginTop: 0 }]}>
                  <Text style={styles.pickerTitle}>Swap {a.name} in for…</Text>
                  {plan.stops.map((st) => {
                    const b = byId.get(st.attractionId);
                    if (!b) return null;
                    return (
                      <ChoiceRow
                        key={st.attractionId}
                        name={b.name}
                        meta={`${st.arrive}–${st.depart} · ${CATEGORY_STYLE[b.categories[0]]?.label ?? ''}`}
                        action="Replace"
                        a11y={`Replace ${b.name} with ${a.name}`}
                        onPress={() => {
                          trip.swapStop(plan, st.attractionId, d.attractionId);
                          setSwapInFor(undefined);
                          setToast(`Swapped ${b.name} for ${a.name}. If it doesn't fit, it moves to "Didn't fit".`);
                        }}
                      />
                    );
                  })}
                  <ChoiceRow
                    name="Let the app choose"
                    meta="Adds it and drops whichever stop fits your likes least"
                    action="Add"
                    a11y={`Add ${a.name} and let the app choose what makes room`}
                    onPress={() => {
                      trip.swapIn(d.attractionId);
                      setSwapInFor(undefined);
                      setToast(`Added ${a.name}. The stop that fit your likes least made room.`);
                    }}
                  />
                </View>
              ) : null}
              </View>
            );
          })}
        </View>
      ) : null}

      <Text style={[styles.small, { marginTop: 16 }]}>{data.destination.origin === 'osm' && !data.neighborhoods.features.some((f) => f.properties.statusSources.length) ? UNKNOWN_DISCLAIMER : CONDITIONS_DISCLAIMER}</Text>
      <AdvisoryNote country={data.destination.country} />
      <View style={{ height: 12 }} />
      <PrimaryButton title="Keep swiping" variant="outline" onPress={() => (router.canGoBack() ? router.back() : router.navigate('/swipe'))} />
    </Screen>
  );
}

/** Up to three photos of the day's stops; the city's own photo when the stops have none. */
function stripPhotos(stops: ({ name: string; photoUrl?: string } | undefined)[], city: string): { uri: string; name: string }[] {
  const own = stops.filter((a): a is { name: string; photoUrl: string } => !!a?.photoUrl).slice(0, 3).map((a) => ({ uri: a.photoUrl, name: a.name }));
  if (own.length) return own;
  const c = cityPhoto(city);
  return c ? [{ uri: c.uri, name: city }] : [];
}

/** "Saturday", from YYYY-MM-DD. */
function dayName(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
}

/** "morning", "afternoon", "evening" or "day", from the start time. */
function dayPart(start: string): string {
  const h = Number(start.slice(0, 2));
  return h < 11 ? 'morning' : h < 16 ? 'afternoon' : h < 21 ? 'evening' : 'night';
}

/** The top of the plan: the places you picked, side by side, with the day's title over them. */
function PhotoStrip({ photos, kicker, title }: { photos: { uri: string; name: string }[]; kicker: string; title: string }) {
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

/** Where the hours came from and how fresh they are, plus the place's own website to confirm. */
function PlaceCheckLine({ check, name }: { check?: PlaceCheck; name: string }) {
  if (!check) return null;
  return (
    <View style={styles.checkRow}>
      <Text style={[styles.checkLine, check.confirm && { color: colors.warnText }]}>
        {check.confirm ? '⚠ ' : ''}
        {check.text}.
      </Text>
      {check.website ? (
        <Pressable
          onPress={() => Linking.openURL(check.website!)}
          accessibilityRole="link"
          accessibilityLabel={`Open the website of ${name}`}
          style={(state) => [{ minHeight: 32, justifyContent: 'center', marginLeft: 6 }, focusRing(state)]}
        >
          <Text style={styles.checkLink}>Website ↗</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** A quiet text button with an icon, for a stop's options once it's open. */
function TextAction(props: { icon: IconName; label: string; a11y: string; onPress: () => void; disabled?: boolean; danger?: boolean; expanded?: boolean }) {
  const color = props.danger ? colors.nope : colors.primary;
  return (
    <Pressable
      onPress={props.onPress}
      disabled={props.disabled}
      accessibilityRole="button"
      accessibilityLabel={props.a11y}
      accessibilityState={{ disabled: !!props.disabled, expanded: props.expanded }}
      hitSlop={4}
      style={(state) => [styles.textAction, props.expanded && styles.textActionOn, props.disabled && { opacity: 0.35 }, focusRing(state)]}
    >
      <Icon name={props.icon} size={15} color={color} />
      <Text style={[styles.textActionLabel, { color }]}>{props.label}</Text>
    </Pressable>
  );
}

/** One concrete way to bring the day's cost down: the biggest line first. */
function cheaperTip(cost: ReturnType<typeof estimateDayCost>): string {
  const { entries, food, taxi } = cost.lines;
  const top = Math.max(entries, food, taxi);
  if (top === 0) return 'See Budget for the breakdown.';
  if (top === taxi) return `Taxis are the biggest part (${cost.taxiRides} ride${cost.taxiRides === 1 ? '' : 's'}): walking or transit for a hop saves the most.`;
  if (top === entries) return 'Entry tickets are the biggest part: swapping a paid stop for a free one saves the most.';
  return 'Food is the biggest part: a cheaper meal stop saves the most.';
}

function Stat({ icon, label, value }: { icon: IconName; label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
        <Icon name={icon} size={14} color={colors.primary} />
        <Text style={styles.statLabel}>{label}</Text>
      </View>
      <Text style={styles.statValue}>{value}</Text>
    </View>
  );
}

function ReservationRow({ entry, nameOf }: { entry: Extract<ReturnType<typeof buildTimeline>[number], { kind: 'reservation' }>; nameOf: (id: string) => string }) {
  const r = entry.reservation;
  return (
    <View style={styles.resRow} accessibilityLabel={`Reservation ${r.title} at ${r.time}`}>
      <Text style={styles.time}>{r.time}</Text>
      <View style={[styles.dotSmall, { backgroundColor: colors.reservation }]} />
      <View style={{ flex: 1 }}>
        <Text style={styles.stopName}>{r.title}</Text>
        <Text style={styles.stopMeta}>{formatDuration(r.durationMinutes)}{r.confirmation ? ` · ${r.confirmation}` : ''}</Text>
        {entry.conflictsWith.length ? <Text style={styles.resWarn}>Overlaps with {entry.conflictsWith.map(nameOf).join(', ')}</Text> : null}
      </View>
    </View>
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

function streetWalkCount(plan: { stops: { legIn: RouteLeg }[]; returnLeg?: RouteLeg }): { street: number; walks: number } {
  const legs = [...plan.stops.map((s) => s.legIn), ...(plan.returnLeg ? [plan.returnLeg] : [])].filter((l) => l.mode === 'walk' && !l.blocked);
  return { street: legs.filter((l) => l.provider === 'osrm').length, walks: legs.length };
}

function TransitRideNote({
  status,
  plan,
  onRetry,
}: {
  status: ReturnType<typeof useTransitRides>['status'];
  plan: { stops: { legIn: RouteLeg }[]; returnLeg?: RouteLeg };
  onRetry: () => void;
}) {
  const rides = [...plan.stops.map((s) => s.legIn), ...(plan.returnLeg ? [plan.returnLeg] : [])].filter((l) => l.mode === 'transit');
  if (status.state === 'off' || !rides.length) return null;
  const real = rides.filter((l) => l.ride).length;
  if (status.state === 'loading') {
    return <Text style={styles.small}>Finding transit lines and stops… {status.done} of {status.total}. Times update when they arrive.</Text>;
  }
  if (status.state === 'unavailable' && real < rides.length) {
    return (
      <Pressable onPress={onRetry} accessibilityRole="button">
        <Text style={styles.small}>
          Couldn't look up transit lines ({status.reason}), so rides are transit/taxi estimates. <Text style={styles.orderLink}>Try again</Text>
        </Text>
      </Pressable>
    );
  }
  if (!real) return null;
  return (
    <Text style={styles.small}>
      {real === rides.length ? 'Rides use' : `${real} of ${rides.length} rides use`} real lines and stops from OpenStreetMap. Ride and wait times are estimates: check the timetable.
    </Text>
  );
}

/** "bus 210", "tram 15E", "the Jubilee line (Underground)". */
function takeWhat(ride: RideSegment): string {
  const word = modeWord(ride);
  if (ride.line.startsWith(`${word} `)) return `${word.toLowerCase()} ${ride.line.slice(word.length + 1)}`;
  return `the ${ride.line} (${word})`;
}

/** Line icon for each kind of ride (the core's emoji stay in shared text). */
const VEHICLE_ICON: Record<TransitVehicle, IconName> = {
  subway: 'train-front-tunnel',
  light_rail: 'tram-front',
  train: 'train-front',
  monorail: 'train-front',
  tram: 'tram-front',
  bus: 'bus',
  trolleybus: 'bus',
  ferry: 'ship',
};

function RideSteps({ ride }: { ride: TransitRide }) {
  const take = (seg: RideSegment) =>
    `Take ${takeWhat(seg)}${seg.towards ? ` towards ${seg.towards}` : ''} for ${seg.stopCount} stop${seg.stopCount > 1 ? 's' : ''} (about ${seg.rideMinutes} min, plus ~${seg.waitMinutes} min wait)`;
  const second = ride.change?.ride;
  const steps: ReactNode[] = [
    <>Walk {ride.walkToMinutes} min to <Text style={styles.rideStop}>{ride.boardName}</Text></>,
    take(ride),
  ];
  if (second) {
    steps.push(
      <>
        Get off at <Text style={styles.rideStop}>{ride.alightName}</Text> and change
        {ride.change!.walkMinutes > 1 ? ` (walk ${ride.change!.walkMinutes} min to ${second.boardName})` : ''}
      </>,
      take(second),
    );
  }
  const last = second ?? ride;
  steps.push(
    <>
      Get off at <Text style={styles.rideStop}>{last.alightName}</Text>, walk {ride.walkFromMinutes} min
    </>,
  );
  return (
    <View style={styles.rideSteps}>
      {steps.map((st, i) => (
        <Text key={i} style={styles.rideStep}>
          {i + 1}. {st}
        </Text>
      ))}
    </View>
  );
}

/** Google Maps transit directions for one ride: live departures, and a way to go when no line was found. */
function MapsTransitLink({ leg, live }: { leg: RouteLeg; live: boolean }) {
  if (!leg.points || leg.points.length < 2) return null;
  const url = directionsUrl([leg.points[0], leg.points[leg.points.length - 1]], 'transit');
  return (
    <Pressable onPress={() => Linking.openURL(url)} accessibilityRole="link" hitSlop={8} style={(state) => [{ alignSelf: 'flex-start', marginTop: 2 }, focusRing(state)]}>
      <Text style={styles.orderLink}>{live ? 'Live times in Google Maps ↗' : 'Transit directions in Google Maps ↗'}</Text>
    </Pressable>
  );
}

/** What a transit leg without a real ride says about itself. */
function estimateLine(leg: RouteLeg, lookup: RideLookup | undefined): string {
  if (leg.provider === 'osrm') {
    const why = lookup === 'loading' ? 'Still looking for a transit line nearby. ' : lookup === 'failed' ? "Couldn't reach transit data. " : '';
    const note = leg.note ? `${leg.note} ` : '';
    return `${note}${why}By road, with a few minutes to get a taxi and city traffic added. Google Maps below has transit options.`;
  }
  if (lookup === 'loading') return 'Looking up lines and stops nearby…';
  if (lookup === 'failed') return "Couldn't reach transit data, so this time is a rough estimate. Google Maps below has the real route.";
  if (leg.note) return leg.note;
  return 'Rough estimate. Google Maps below has the real route, or take a taxi.';
}

function StreetRouteNote({
  status,
  streets,
  onRetry,
}: {
  status: ReturnType<typeof useStreetRoutes>['status'];
  streets: { street: number; walks: number };
  onRetry: () => void;
}) {
  if (status.state === 'off' || !streets.walks) return null;
  if (status.state === 'loading') {
    return <Text style={styles.small}>Finding street routes… {status.done} of {status.total}. Times update when they arrive.</Text>;
  }
  if (status.state === 'unavailable' && streets.street < streets.walks) {
    return (
      <Pressable onPress={onRetry} accessibilityRole="button">
        <Text style={styles.small}>
          Street routing isn't reachable ({status.reason}), so walks are straight-line estimates. <Text style={styles.orderLink}>Try again</Text>
        </Text>
      </Pressable>
    );
  }
  if (status.state === 'partial' && streets.street < streets.walks) {
    return (
      <Pressable onPress={onRetry} accessibilityRole="button">
        <Text style={styles.small}>
          {streets.street} of {streets.walks} walks follow streets. {status.failed} couldn't be routed ({status.reason}), so those are straight-line estimates.{' '}
          <Text style={styles.orderLink}>Try again</Text>
        </Text>
      </Pressable>
    );
  }
  return (
    <Text style={styles.small}>
      {streets.street === streets.walks ? 'Walks follow streets' : `${streets.street} of ${streets.walks} walks follow streets; the rest are estimates`} (OpenStreetMap routing).
    </Text>
  );
}

function Leg({
  leg,
  nb,
  lookup,
}: {
  leg: RouteLeg;
  nb: (id?: string) => NeighborhoodProperties | undefined;
  /** Transit legs: whether a real ride is still being looked up, or the lookup failed. */
  lookup?: ReadonlyMap<string, RideLookup>;
}) {
  // Only name the areas on the way that call for care; calm ones would repeat under every walk.
  const via = (leg.viaNeighborhoodIds ?? [])
    .map((id) => nb(id))
    .filter((p): p is NeighborhoodProperties => !!p && (p.cautionLevel === 'elevated' || p.cautionLevel === 'high' || p.visitorStatus === 'avoid' || p.visitorStatus === 'avoid-after-dark'));
  const isRide = leg.mode !== 'walk';
  const key = isRide && leg.points && leg.points.length > 1 ? transitKey(leg.points[0], leg.points[leg.points.length - 1]) : undefined;
  return (
    <View style={styles.leg}>
      <View style={[styles.legLine, isRide ? (leg.ride ? styles.legLineRide : styles.legLineEstimate) : null]} />
      <View style={{ flex: 1 }}>
        {leg.ride ? (
          <>
            <View style={styles.rideHead}>
              <Icon name={VEHICLE_ICON[leg.ride.vehicle]} size={16} color={RIDE_COLOR} />
              <Text style={[styles.rideTitle, { flex: 1 }]}>
                {leg.ride.change
                  ? `${segmentHead(leg.ride)}, then ${segmentHead(leg.ride.change.ride)}`
                  : `${segmentHead(leg.ride)}${leg.ride.towards ? ` towards ${leg.ride.towards}` : ''}`}
              </Text>
            </View>
            <Text style={styles.legSub}>
              {formatDuration(leg.durationMinutes)} door to door · {(leg.distanceMeters / 1000).toFixed(1)} km
            </Text>
            <RideSteps ride={leg.ride} />
            <MapsTransitLink leg={leg} live />
          </>
        ) : isRide ? (
          <>
            <View style={styles.rideHead}>
              <Icon name="car-taxi-front" size={16} color={colors.muted} />
              <Text style={[styles.rideTitle, { flex: 1 }]}>
              {leg.provider === 'osrm' ? 'Taxi' : 'Transit or taxi'} · about {formatDuration(leg.durationMinutes)} · {(leg.distanceMeters / 1000).toFixed(1)} km
              </Text>
            </View>
            <Text style={styles.legSub}>{estimateLine(leg, key ? lookup?.get(key) : undefined)}</Text>
            <MapsTransitLink leg={leg} live={false} />
          </>
        ) : (
          <Text style={styles.legText}>
            Walk {formatDuration(leg.durationMinutes)} · {(leg.distanceMeters / 1000).toFixed(1)} km
            {leg.provider === 'osrm' ? ' · via streets' : ''}
          </Text>
        )}
        {via.length ? (
          <View style={styles.viaRow}>
            <Text style={styles.legSub}>via </Text>
            {via.map((p) => {
              const c = cautionStyle(p);
              return (
                <View key={p.id} style={[styles.viaChip, { backgroundColor: c.bg }]} accessibilityLabel={`${p.name}, ${c.label}`}>
                  <View style={[styles.viaDot, { backgroundColor: c.dot }]} />
                  <Text style={[styles.legSub, { color: c.fg }]}>{p.name}</Text>
                </View>
              );
            })}
          </View>
        ) : null}
        {leg.note && !(isRide && !leg.ride) ? <Text style={[styles.legSub, leg.blocked ? { color: colors.nope } : null]}>{leg.note}</Text> : null}
      </View>
    </View>
  );
}

function walkSummary(plan: { stops: { legIn: RouteLeg }[]; returnLeg?: RouteLeg }): string {
  const legs = [...plan.stops.map((s) => s.legIn), ...(plan.returnLeg ? [plan.returnLeg] : [])];
  const walk = legs.filter((l) => l.mode === 'walk');
  const km = walk.reduce((s, l) => s + l.distanceMeters, 0) / 1000;
  const min = walk.reduce((s, l) => s + l.durationMinutes, 0);
  const rides = legs.length - walk.length;
  return `${km.toFixed(1)} km · ${formatDuration(min)}${rides ? ` + ${rides} ride${rides > 1 ? 's' : ''}` : ''}`;
}

/**
 * One "Open in Google Maps" button. Google takes about 10 points per link, so a long day
 * needs more than one; the first part is the button and the rest are small links under it.
 */
function GoogleMapsButton({ links }: { links: { url: string; label: string }[] }) {
  if (!links.length) return null;
  const [first, ...rest] = links;
  return (
    <View style={styles.gmRow}>
      <Pressable
        onPress={() => Linking.openURL(first.url)}
        accessibilityRole="link"
        accessibilityLabel={`Open in Google Maps: ${first.label}`}
        style={(state) => [styles.gmBtn, focusRing(state)]}
      >
        <Icon name="navigation" size={15} color="#fff" style={{ marginRight: 6 }} />
        <Text style={styles.gmText}>Open route in Google Maps ↗</Text>
      </Pressable>
      {rest.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' }}>
          <Text style={styles.small}>Long day, so Google splits it: </Text>
          {[first, ...rest].map((l) => (
            <Pressable
              key={l.url}
              onPress={() => Linking.openURL(l.url)}
              accessibilityRole="link"
              accessibilityLabel={`Open in Google Maps: ${l.label}`}
              hitSlop={8}
              style={(state) => [{ minHeight: 32, justifyContent: 'center', marginRight: 12 }, focusRing(state)]}
            >
              <Text style={styles.orderLink}>{l.label} ↗</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function SmallButton({ title, onPress, a11y, icon }: { title: string; onPress: () => void; a11y?: string; icon?: IconName }) {
  return (
    <Pressable
      onPress={onPress}
      style={(state) => [styles.smallBtn, state.pressed && { backgroundColor: colors.selectedBg }, focusRing(state)]}
      accessibilityRole="button"
      accessibilityLabel={a11y}
    >
      {icon ? <Icon name={icon} size={16} color={colors.primary} style={{ marginRight: 6 }} /> : null}
      <Text style={styles.smallBtnText}>{title}</Text>
    </Pressable>
  );
}

/** One choice in a swap picker: the place, a short line about it, and the action. */
function ChoiceRow({ name, meta, action, a11y, onPress }: { name: string; meta: string; action: string; a11y: string; onPress: () => void }) {
  return (
    <View style={styles.choice}>
      <View style={{ flex: 1, marginRight: space.sm }}>
        <Text style={styles.choiceName} numberOfLines={2}>{name}</Text>
        {meta ? <Text style={styles.stopMeta}>{meta}</Text> : null}
      </View>
      <ChipButton label={action} a11y={a11y} onPress={onPress} />
    </View>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', marginTop: space.md, gap: space.sm },
  strip: { marginHorizontal: -space.lg, marginTop: -space.lg, overflow: 'hidden', backgroundColor: colors.night, justifyContent: 'flex-end' },
  stripGrid: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, flexDirection: 'row', gap: 3 },
  stripMain: { flex: 2 },
  stripSide: { flex: 1, gap: 3 },
  stripText: { paddingHorizontal: space.lg, paddingBottom: 14 },
  stripKicker: { color: 'rgba(255,255,255,0.9)', fontSize: 12, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase' },
  stripTitle: { color: '#fff', fontFamily: fonts.display, fontSize: 30, lineHeight: 34, letterSpacing: -0.6, marginTop: 2 },
  stats: { flexDirection: 'row', flexWrap: 'wrap', marginTop: space.md, columnGap: space.xl, rowGap: space.sm },
  stat: {},
  statLabel: { fontSize: 11, fontWeight: '600', color: colors.muted, textTransform: 'uppercase', letterSpacing: 0.8 },
  statValue: { fontSize: 15, fontWeight: '700', color: colors.text, marginTop: 4 },
  checkRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginTop: 2 },
  checkLine: { color: colors.muted, fontSize: 12, flexShrink: 1 },
  checkLink: { color: colors.link, fontSize: 12, fontWeight: '600', textDecorationLine: 'underline' },
  resRow: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 10, backgroundColor: colors.reservationBg, borderRadius: radius.md, marginVertical: 4, paddingRight: 10 },
  resWarn: { color: colors.warnText, backgroundColor: colors.warnBg, borderRadius: 6, padding: 4, fontSize: 12, marginTop: 4, alignSelf: 'flex-start' },
  sub: { color: colors.text, marginTop: 4 },
  small: { color: colors.muted, fontSize: 13, marginTop: space.sm },
  timeline: { marginTop: 0 },
  stop: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 6 },
  time: { width: 54, fontFamily: fonts.display, fontSize: 18, color: colors.text, paddingTop: 4, fontVariant: ['tabular-nums'] },
  dotSmall: { width: 12, height: 12, borderRadius: 6, marginTop: 9, marginLeft: 10, marginRight: 20 },
  stopCard: { flex: 1, paddingVertical: space.xs },
  stopHead: { flexDirection: 'row', alignItems: 'flex-start', borderRadius: radius.md },
  thumb: { width: 64, height: 64, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', marginRight: space.md, overflow: 'hidden' },
  stopBody: { flex: 1 },
  stopName: { fontSize: 19, lineHeight: 23, fontFamily: fonts.display, color: colors.text, paddingTop: 2 },
  stopMeta: { color: colors.muted, fontSize: 13, marginTop: 2 },
  flagRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  flagDot: { width: 6, height: 6, borderRadius: 3 },
  flagText: { fontSize: 12, fontWeight: '600', flexShrink: 1 },
  doneBox: { width: 30, height: 30, borderRadius: 15, borderWidth: 2, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', marginTop: 4, marginLeft: 8 },
  doneBoxOn: { backgroundColor: colors.like, borderColor: colors.like },
  stopMore: { marginTop: space.sm, paddingTop: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', marginTop: space.sm, marginLeft: -6 },
  textAction: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 40, paddingHorizontal: 6, borderRadius: 999 },
  textActionOn: { backgroundColor: colors.selectedBg },
  textActionLabel: { fontSize: 13, fontWeight: '600' },
  orderBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, backgroundColor: colors.surface, borderRadius: radius.md, padding: 10 },
  orderText: { color: colors.text, fontSize: 13 },
  orderLink: { color: colors.primary, fontWeight: '700', fontSize: 13 },
  current: { backgroundColor: colors.selectedBg, borderRadius: radius.lg, marginLeft: -8, paddingLeft: 8, paddingRight: 8 },
  mealRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 1 },
  mealTag: { fontSize: 11, fontFamily: fonts.bold, color: colors.primary, letterSpacing: 0.6 },
  nowTag: { fontSize: 11, fontFamily: fonts.bold, color: colors.primary, letterSpacing: 0.6 },
  gmRow: { marginTop: 8 },
  gmBtn: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.mapsBlue, borderRadius: radius.md, minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, marginBottom: 6, alignSelf: 'flex-start' },
  gmText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  leg: { flexDirection: 'row', paddingLeft: 54 },
  legLine: { width: 0, borderLeftWidth: 2, borderStyle: 'dashed', borderColor: colors.primary, opacity: 0.5, marginLeft: 31, marginRight: 17, minHeight: 34 },
  legLineRide: { width: 4, borderLeftWidth: 0, marginLeft: 30, marginRight: 16, backgroundColor: RIDE_COLOR, opacity: 1 },
  legLineEstimate: { borderColor: colors.muted },
  rideHead: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: 4 },
  rideTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  rideSteps: { marginTop: 4, marginBottom: 4, gap: 2 },
  rideStep: { color: colors.text, fontSize: 13 },
  rideStop: { fontWeight: '700' },
  legText: { color: colors.text, fontSize: 13, paddingVertical: 4 },
  legSub: { color: colors.muted, fontSize: 13 },
  viaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginBottom: 4 },
  viaChip: { flexDirection: 'row', alignItems: 'center', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, marginRight: 4, marginBottom: 2 },
  viaDot: { width: 6, height: 6, borderRadius: 3, marginRight: 4 },
  picker: { marginTop: space.sm, padding: space.sm, paddingBottom: 4, backgroundColor: colors.surface, borderRadius: radius.md },
  pickerTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  pickerHead: { color: colors.muted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.8, marginTop: space.sm },
  choice: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  choiceName: { color: colors.text, fontSize: 15, fontWeight: '600' },
  dnf: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  smallBtn: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: 999, minHeight: 44, justifyContent: 'center', paddingHorizontal: 14 },
  smallBtnText: { color: colors.primary, fontWeight: '700', fontSize: 14 },
});
