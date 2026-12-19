/** Reservations pinned to the day: a time, a length, a confirmation code. The plan shows which stops they overlap. */
import { useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { colors, space } from '../src/components/theme';
import { Button, Centered, IconButton, Pill, Screen, TextField } from '../src/components/ui';
import { buildTimeline, isValidTime, normalizeTime } from '../src/core/tripExtras';
import { formatDuration } from '../src/core/time';
import { useExtras } from '../src/state/ExtrasContext';
import { useTrip } from '../src/state/TripContext';

export default function Reservations() {
  const trip = useTrip();
  const { extras, addReservation, removeReservation } = useExtras();
  const [title, setTitle] = useState('');
  const [time, setTime] = useState('');
  const [minutes, setMinutes] = useState('60');
  const [code, setCode] = useState('');
  const [notes, setNotes] = useState('');
  const [attractionId, setAttractionId] = useState<string>();
  const [error, setError] = useState<string>();
  const plan = trip.plan;

  const timeline = useMemo(() => (plan ? buildTimeline(plan, extras.reservations) : []), [plan, extras.reservations]);
  const name = (id: string) => trip.byId.get(id)?.name ?? id;

  const add = () => {
    if (!title.trim()) return setError('Give the reservation a name, like "Dinner at Cervejaria".');
    if (!isValidTime(time)) return setError('Enter the time as HH:MM, like 19:30.');
    const mins = Number(minutes);
    if (!Number.isFinite(mins) || mins < 5 || mins > 600) return setError('How long it lasts should be between 5 and 600 minutes.');
    setError(undefined);
    addReservation({
      title: title.trim(),
      time: normalizeTime(time),
      durationMinutes: Math.round(mins),
      confirmation: code.trim() || undefined,
      notes: notes.trim() || undefined,
      attractionId,
    });
    setTitle(''); setTime(''); setCode(''); setNotes(''); setAttractionId(undefined);
  };

  if (!trip.ready) return <Centered><ActivityIndicator /></Centered>;
  if (!trip.settings) {
    return <Centered><Text style={styles.sub}>Set up a trip first, then add reservations.</Text></Centered>;
  }
  const mine = timeline.filter((e) => e.kind === 'reservation');

  return (
    <Screen>
      <Text style={styles.sub}>Times are local to {trip.data?.destination.name ?? 'the city'}. Your plan keeps its stops; any overlap is shown so you can decide.</Text>

      <TextField value={title} onChangeText={setTitle} placeholder="What is it? (dinner, tour, tickets…)" accessibilityLabel="Reservation name" />
      <View style={styles.row}>
        <TextField value={time} onChangeText={setTime} placeholder="Time 19:30" keyboardType="numbers-and-punctuation" accessibilityLabel="Reservation time" style={{ flex: 1 }} />
        <TextField value={minutes} onChangeText={setMinutes} placeholder="Minutes" keyboardType="number-pad" accessibilityLabel="Length in minutes" style={{ width: 110, marginLeft: space.sm }} />
      </View>
      <TextField value={code} onChangeText={setCode} placeholder="Confirmation code (optional)" autoCapitalize="characters" accessibilityLabel="Confirmation code" />
      <TextField value={notes} onChangeText={setNotes} placeholder="Notes (optional)" accessibilityLabel="Notes" />
      {plan?.stops.length ? (
        <>
          <Text style={styles.label}>It's at a stop in your plan (optional)</Text>
          <View style={styles.wrap}>
            {plan.stops.map((st) => (
              <Pill key={st.attractionId} label={name(st.attractionId)} on={attractionId === st.attractionId} onPress={() => setAttractionId(attractionId === st.attractionId ? undefined : st.attractionId)} />
            ))}
          </View>
        </>
      ) : null}
      {error ? <Text style={styles.err}>{error}</Text> : null}
      <Button title="Add reservation" onPress={add} style={{ marginTop: space.xs }} />

      <Text style={styles.h}>On your day ({mine.length})</Text>
      {mine.length === 0 ? <Text style={styles.sub}>No reservations yet.</Text> : null}
      {mine.map((e) =>
        e.kind === 'reservation' ? (
          <View key={e.reservation.id} style={styles.card}>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>{e.reservation.time}  {e.reservation.title}</Text>
              <Text style={styles.sub}>
                {formatDuration(e.reservation.durationMinutes)}
                {e.reservation.attractionId ? ` · at ${name(e.reservation.attractionId)}` : ''}
                {e.reservation.confirmation ? ` · ${e.reservation.confirmation}` : ''}
              </Text>
              {e.reservation.notes ? <Text style={styles.sub}>{e.reservation.notes}</Text> : null}
              {e.conflictsWith.length ? <Text style={styles.warn}>Overlaps with {e.conflictsWith.map(name).join(', ')}. Move a stop or change the time.</Text> : null}
            </View>
            <IconButton label={`Delete reservation ${e.reservation.title}`} glyph="✕" onPress={() => removeReservation(e.reservation.id)} />
          </View>
        ) : null,
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  h: { fontSize: 17, fontWeight: '700', color: colors.text, marginTop: 24, marginBottom: space.sm },
  label: { fontSize: 13, fontWeight: '600', color: colors.muted, marginTop: space.xs, marginBottom: 6 },
  sub: { color: colors.muted, fontSize: 13, marginTop: 2, marginBottom: space.sm },
  row: { flexDirection: 'row' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  err: { color: colors.dangerText, backgroundColor: colors.dangerBg, borderRadius: 8, padding: 8, fontSize: 13, marginBottom: 6 },
  card: { flexDirection: 'row', alignItems: 'flex-start', padding: space.md, borderRadius: 12, backgroundColor: colors.surface, marginBottom: 10 },
  cardTitle: { fontSize: 16, fontWeight: '700', color: colors.text },
  warn: { color: colors.warnText, backgroundColor: colors.warnBg, borderRadius: 6, padding: 6, fontSize: 12, marginTop: 4 },
});
