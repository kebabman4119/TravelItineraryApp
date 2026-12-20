/** Reservations pinned to the day: a time, a length, a confirmation code. The plan shows which stops they overlap. */
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Text } from '../src/components/Text';

import { colors, space } from '../src/components/theme';
import { Button, Centered, IconButton, Notice, Pill, Screen, SectionTitle, TextField, Toast } from '../src/components/ui';
import { buildTimeline, isValidTime, normalizeTime, type Reservation } from '../src/core/tripExtras';
import { formatDuration } from '../src/core/time';
import { useExtras } from '../src/state/ExtrasContext';
import { useTrip } from '../src/state/TripContext';

type Draft = Omit<Reservation, 'id'>;

export default function Reservations() {
  const trip = useTrip();
  const { extras, addReservation, updateReservation, removeReservation } = useExtras();
  const [editingId, setEditingId] = useState<string>();
  const [formKey, setFormKey] = useState(0);
  const [toast, setToast] = useState<string>();
  const dismissToast = useCallback(() => setToast(undefined), []);
  const plan = trip.plan;

  const timeline = useMemo(() => (plan ? buildTimeline(plan, extras.reservations) : []), [plan, extras.reservations]);
  const name = (id: string) => trip.byId.get(id)?.name ?? id;

  if (!trip.ready) return <Centered><ActivityIndicator /></Centered>;
  if (!trip.settings) {
    return <Centered><Text style={[styles.sub, { textAlign: 'center', fontSize: 15 }]}>Set up a trip first, then add reservations.</Text></Centered>;
  }
  const mine = timeline.filter((e) => e.kind === 'reservation');

  return (
    <Screen overlay={<Toast message={toast} onDismiss={dismissToast} />}>
      <Text style={styles.sub}>Times are local to {trip.data?.destination.name ?? 'the city'}. Your plan keeps its stops; any overlap is shown so you can decide.</Text>

      <SectionTitle style={{ marginTop: space.sm }}>On your day ({mine.length})</SectionTitle>
      {mine.length === 0 ? <Text style={styles.empty}>No reservations yet. Add a dinner, a tour or tickets below and it shows on your plan.</Text> : null}
      {mine.map((e) =>
        e.kind !== 'reservation' ? null : editingId === e.reservation.id ? (
          <View key={e.reservation.id} style={styles.card} accessibilityLabel={`Editing reservation ${e.reservation.title}`}>
            <View style={{ flex: 1 }}>
              <ReservationForm
                initial={e.reservation}
                stops={plan?.stops.map((st) => st.attractionId) ?? []}
                nameOf={name}
                submitTitle="Save changes"
                onSubmit={(d) => {
                  updateReservation(e.reservation.id, d);
                  setEditingId(undefined);
                  setToast(`Saved ${d.title} at ${d.time}.`);
                }}
                onCancel={() => setEditingId(undefined)}
              />
            </View>
          </View>
        ) : (
          <View key={e.reservation.id} style={styles.card}>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>{e.reservation.time}  {e.reservation.title}</Text>
              <Text style={styles.sub}>
                {formatDuration(e.reservation.durationMinutes)}
                {e.reservation.attractionId ? ` · at ${name(e.reservation.attractionId)}` : ''}
                {e.reservation.confirmation ? ` · ${e.reservation.confirmation}` : ''}
              </Text>
              {e.reservation.notes ? <Text style={styles.sub}>{e.reservation.notes}</Text> : null}
              {e.conflictsWith.length ? <Text style={styles.warn}>⚠ Overlaps with {e.conflictsWith.map(name).join(', ')}. Move a stop or change the time.</Text> : null}
            </View>
            <IconButton label={`Edit reservation ${e.reservation.title}`} icon="pencil" onPress={() => setEditingId(e.reservation.id)} />
            <IconButton label={`Delete reservation ${e.reservation.title}`} icon="x" onPress={() => removeReservation(e.reservation.id)} />
          </View>
        ),
      )}
      <SectionTitle>Add a reservation</SectionTitle>
      <ReservationForm
        key={formKey}
        stops={plan?.stops.map((st) => st.attractionId) ?? []}
        nameOf={name}
        submitTitle="Add reservation"
        onSubmit={(d) => {
          addReservation(d);
          setToast(`Added ${d.title} at ${d.time}.`);
          setFormKey((k) => k + 1); // a fresh, empty form
        }}
      />
    </Screen>
  );
}

/** The fields of one reservation, used both to add a new one and to edit one in place. */
function ReservationForm({
  initial,
  stops,
  nameOf,
  submitTitle,
  onSubmit,
  onCancel,
}: {
  initial?: Reservation;
  stops: string[];
  nameOf: (id: string) => string;
  submitTitle: string;
  onSubmit: (d: Draft) => void;
  onCancel?: () => void;
}) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [time, setTime] = useState(initial?.time ?? '');
  const [minutes, setMinutes] = useState(String(initial?.durationMinutes ?? 60));
  const [code, setCode] = useState(initial?.confirmation ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [attractionId, setAttractionId] = useState<string | undefined>(initial?.attractionId);
  const [error, setError] = useState<string>();
  // Editing a reservation whose stop has left the plan still offers that stop, so it isn't dropped by accident.
  const stopIds = attractionId && !stops.includes(attractionId) ? [...stops, attractionId] : stops;

  const submit = () => {
    if (!title.trim()) return setError('Give the reservation a name, like "Dinner at Cervejaria".');
    if (!isValidTime(time)) return setError('Enter the time as HH:MM, like 19:30.');
    const mins = Number(minutes);
    if (!Number.isFinite(mins) || mins < 5 || mins > 600) return setError('How long it lasts should be between 5 and 600 minutes.');
    setError(undefined);
    onSubmit({
      title: title.trim(),
      time: normalizeTime(time),
      durationMinutes: Math.round(mins),
      confirmation: code.trim() || undefined,
      notes: notes.trim() || undefined,
      attractionId,
    });
  };

  return (
    <>
      <TextField label="What is it?" value={title} onChangeText={setTitle} placeholder="Dinner, tour, tickets…" accessibilityLabel="Reservation name" autoFocus={!!initial} />
      <View style={styles.row}>
        <TextField label="Time (24 h)" containerStyle={{ flex: 1 }} value={time} onChangeText={setTime} placeholder="19:30" keyboardType="numbers-and-punctuation" accessibilityLabel="Reservation time" />
        <TextField label="Lasts (minutes)" containerStyle={{ width: 130, marginLeft: space.sm }} value={minutes} onChangeText={setMinutes} placeholder="60" keyboardType="number-pad" accessibilityLabel="Length in minutes" />
      </View>
      <TextField label="Confirmation code (optional)" value={code} onChangeText={setCode} autoCapitalize="characters" accessibilityLabel="Confirmation code" />
      <TextField label="Notes (optional)" value={notes} onChangeText={setNotes} accessibilityLabel="Notes" />
      {stopIds.length ? (
        <>
          <Text style={styles.label}>It's at a stop in your plan (optional)</Text>
          <View style={styles.wrap}>
            {stopIds.map((id) => (
              <Pill key={id} label={nameOf(id)} on={attractionId === id} onPress={() => setAttractionId(attractionId === id ? undefined : id)} />
            ))}
          </View>
        </>
      ) : null}
      {error ? (
        <Notice tone="danger" alert>
          {error}
        </Notice>
      ) : null}
      <View style={[styles.row, { marginTop: space.md }]}>
        <Button title={submitTitle} onPress={submit} style={{ flex: 1 }} />
        {onCancel ? <Button title="Cancel" variant="outline" onPress={onCancel} style={{ flex: 1, marginLeft: space.sm }} /> : null}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  empty: { color: colors.muted, fontSize: 15 },
  label: { fontSize: 13, fontWeight: '600', color: colors.muted, marginTop: space.xs, marginBottom: 6 },
  sub: { color: colors.muted, fontSize: 13, marginTop: 2, marginBottom: space.sm },
  row: { flexDirection: 'row' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  card: { flexDirection: 'row', alignItems: 'flex-start', padding: space.md, borderRadius: 12, backgroundColor: colors.surface, marginBottom: 10 },
  cardTitle: { fontSize: 16, fontWeight: '700', color: colors.text },
  warn: { color: colors.warnText, backgroundColor: colors.warnBg, borderRadius: 6, padding: 6, fontSize: 12, marginTop: 4 },
});
