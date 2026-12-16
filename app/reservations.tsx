/** Reservations pinned to the day: a time, a length, a confirmation code. The plan shows which stops they overlap. */
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { colors } from '../src/components/theme';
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
  const plan = useMemo(() => trip.buildPlan(), [trip.buildPlan]);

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

  if (!trip.settings) {
    return <View style={styles.center}><Text style={styles.sub}>Set up a trip first, then add reservations.</Text></View>;
  }
  const mine = timeline.filter((e) => e.kind === 'reservation');

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.title}>Reservations</Text>
      <Text style={styles.sub}>Times are local to {trip.data?.destination.name ?? 'the city'}. Your plan keeps its stops; any overlap is shown so you can decide.</Text>

      <TextInput value={title} onChangeText={setTitle} placeholder="What is it? (dinner, tour, tickets…)" placeholderTextColor={colors.muted} accessibilityLabel="Reservation name" style={styles.input} />
      <View style={styles.row}>
        <TextInput value={time} onChangeText={setTime} placeholder="Time 19:30" placeholderTextColor={colors.muted} keyboardType="numbers-and-punctuation" accessibilityLabel="Reservation time" style={[styles.input, { flex: 1 }]} />
        <TextInput value={minutes} onChangeText={setMinutes} placeholder="Minutes" placeholderTextColor={colors.muted} keyboardType="number-pad" accessibilityLabel="Length in minutes" style={[styles.input, { width: 100, marginLeft: 8 }]} />
      </View>
      <TextInput value={code} onChangeText={setCode} placeholder="Confirmation code (optional)" placeholderTextColor={colors.muted} autoCapitalize="characters" accessibilityLabel="Confirmation code" style={styles.input} />
      <TextInput value={notes} onChangeText={setNotes} placeholder="Notes (optional)" placeholderTextColor={colors.muted} accessibilityLabel="Notes" style={styles.input} />
      {plan?.stops.length ? (
        <>
          <Text style={styles.label}>It's at a stop in your plan (optional)</Text>
          <View style={styles.wrap}>
            {plan.stops.map((st) => {
              const on = attractionId === st.attractionId;
              return (
                <Pressable key={st.attractionId} onPress={() => setAttractionId(on ? undefined : st.attractionId)} style={[styles.pill, on && styles.pillOn]} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
                  <Text style={[styles.pillText, on && { color: '#fff' }]}>{name(st.attractionId)}</Text>
                </Pressable>
              );
            })}
          </View>
        </>
      ) : null}
      {error ? <Text style={styles.err}>{error}</Text> : null}
      <Pressable onPress={add} style={styles.btn} accessibilityRole="button"><Text style={styles.btnText}>Add reservation</Text></Pressable>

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
            <Pressable onPress={() => removeReservation(e.reservation.id)} accessibilityRole="button" accessibilityLabel={`Delete reservation ${e.reservation.title}`}>
              <Text style={styles.x}>✕</Text>
            </Pressable>
          </View>
        ) : null,
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, paddingBottom: 48 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  title: { fontSize: 24, fontWeight: '800', color: colors.text },
  h: { fontSize: 16, fontWeight: '700', color: colors.text, marginTop: 20, marginBottom: 8 },
  label: { fontSize: 13, fontWeight: '600', color: colors.muted, marginTop: 4, marginBottom: 6 },
  sub: { color: colors.muted, fontSize: 13, marginTop: 2, marginBottom: 8 },
  row: { flexDirection: 'row' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, color: colors.text, backgroundColor: '#fff', marginBottom: 8 },
  btn: { backgroundColor: colors.primary, borderRadius: 10, paddingVertical: 12, alignItems: 'center', marginTop: 6 },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  pill: { borderWidth: 1, borderColor: colors.border, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 7, marginRight: 8, marginBottom: 8, backgroundColor: '#fff' },
  pillOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  pillText: { color: colors.text, fontSize: 14 },
  err: { color: colors.dangerText, backgroundColor: colors.dangerBg, borderRadius: 8, padding: 8, fontSize: 13, marginBottom: 6 },
  card: { flexDirection: 'row', alignItems: 'flex-start', padding: 12, borderRadius: 12, backgroundColor: colors.surface, marginBottom: 10 },
  cardTitle: { fontSize: 16, fontWeight: '700', color: colors.text },
  warn: { color: colors.warnText, backgroundColor: colors.warnBg, borderRadius: 6, padding: 6, fontSize: 12, marginTop: 4 },
  x: { color: colors.muted, fontSize: 16, paddingHorizontal: 10, paddingVertical: 4 },
});
