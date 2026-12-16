/**
 * Budget and expenses for the trip day: add what you spend, split it between
 * people, see who owes whom. Everything is saved on the device (works offline).
 */
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { colors } from '../src/components/theme';
import {
  budgetStatus, EXPENSE_CATEGORIES, formatMoney, parseAmount, settle, type ExpenseCategory,
} from '../src/core/tripExtras';
import { useExtras } from '../src/state/ExtrasContext';
import { useTrip } from '../src/state/TripContext';

const CAT_EMOJI: Record<ExpenseCategory, string> = { food: '🍽', tickets: '🎟', transport: '🚕', shopping: '🛍', lodging: '🛏', other: '•' };

export default function Budget() {
  const trip = useTrip();
  const x = useExtras();
  const { extras } = x;
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('food');
  const [paidBy, setPaidBy] = useState<string>();
  const [sharers, setSharers] = useState<string[]>([]); // empty = everyone
  const [attractionId, setAttractionId] = useState<string>();
  const [budgetText, setBudgetText] = useState('');
  const [personName, setPersonName] = useState('');
  const [error, setError] = useState<string>();

  const s = useMemo(() => settle(extras.expenses, extras.people), [extras.expenses, extras.people]);
  const status = budgetStatus(s.totalCents, extras.budgetCents);
  const money = (c: number) => formatMoney(c, extras.currency);
  const name = (id: string) => extras.people.find((p) => p.id === id)?.name ?? 'Someone';
  const payer = extras.people.some((p) => p.id === paidBy) ? paidBy! : extras.people[0].id;
  const plan = useMemo(() => trip.buildPlan(), [trip.buildPlan]);
  const stops = plan?.stops ?? [];

  const add = () => {
    const cents = parseAmount(amount);
    if (!cents) return setError('Enter an amount greater than zero, like 12.50.');
    setError(undefined);
    x.addExpense({
      title: title.trim() || (attractionId ? trip.byId.get(attractionId)?.name ?? 'Expense' : 'Expense'),
      amountCents: cents,
      category,
      paidBy: payer,
      splitAmong: sharers.filter((id) => extras.people.some((p) => p.id === id)),
      attractionId,
    });
    setTitle('');
    setAmount('');
    setAttractionId(undefined);
  };

  if (!trip.settings) {
    return (
      <View style={styles.center}>
        <Text style={styles.sub}>Set up a trip first, then come back to track spending.</Text>
      </View>
    );
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.title}>Spent: {money(s.totalCents)}</Text>
      {status.state !== 'none' ? (
        <Text
          style={[styles.status, status.state === 'over' && styles.over, status.state === 'near' && styles.near]}
          accessibilityRole="alert"
        >
          {status.state === 'over'
            ? `Over budget by ${money(-status.remaining)}`
            : `${money(status.remaining)} left of ${money(status.budget)}${status.state === 'near' ? ' (almost used up)' : ''}`}
        </Text>
      ) : (
        <Text style={styles.sub}>No budget set. Add one below if you want a warning before you overspend.</Text>
      )}

      <Text style={styles.h}>Budget</Text>
      <View style={styles.row}>
        <TextInput
          value={extras.currency}
          onChangeText={x.setCurrency}
          placeholder="EUR"
          placeholderTextColor={colors.muted}
          autoCapitalize="characters"
          maxLength={4}
          accessibilityLabel="Currency"
          style={[styles.input, { width: 70 }]}
        />
        <TextInput
          value={budgetText}
          onChangeText={setBudgetText}
          onEndEditing={() => {
            if (!budgetText.trim()) return x.setBudget(undefined);
            const c = parseAmount(budgetText);
            if (c) x.setBudget(c);
          }}
          placeholder={extras.budgetCents ? formatMoney(extras.budgetCents) : 'Total budget, e.g. 150'}
          placeholderTextColor={colors.muted}
          keyboardType="decimal-pad"
          accessibilityLabel="Total budget"
          style={[styles.input, { flex: 1, marginLeft: 8 }]}
        />
      </View>

      <Text style={styles.h}>People</Text>
      <View style={styles.wrap}>
        {extras.people.map((p) => (
          <View key={p.id} style={styles.person}>
            <TextInput
              defaultValue={p.name}
              onEndEditing={(e) => x.renamePerson(p.id, e.nativeEvent.text)}
              accessibilityLabel={`Name of ${p.name}`}
              style={styles.personInput}
            />
            {extras.people.length > 1 ? (
              <Pressable
                onPress={() => {
                  if (!x.removePerson(p.id)) setError(`${p.name} is part of an expense, so can't be removed. Delete or edit those expenses first.`);
                }}
                accessibilityRole="button"
                accessibilityLabel={`Remove ${p.name}`}
              >
                <Text style={styles.x}>✕</Text>
              </Pressable>
            ) : null}
          </View>
        ))}
      </View>
      <View style={styles.row}>
        <TextInput
          value={personName}
          onChangeText={setPersonName}
          onSubmitEditing={() => { x.addPerson(personName); setPersonName(''); }}
          placeholder="Add a person"
          placeholderTextColor={colors.muted}
          accessibilityLabel="Add a person"
          style={[styles.input, { flex: 1 }]}
        />
        <Pressable onPress={() => { x.addPerson(personName); setPersonName(''); }} style={styles.btn} accessibilityRole="button">
          <Text style={styles.btnText}>Add</Text>
        </Pressable>
      </View>

      <Text style={styles.h}>Add an expense</Text>
      <TextInput value={title} onChangeText={setTitle} placeholder="What for? (optional)" placeholderTextColor={colors.muted} accessibilityLabel="Expense description" style={styles.input} />
      <TextInput value={amount} onChangeText={setAmount} placeholder="Amount" placeholderTextColor={colors.muted} keyboardType="decimal-pad" accessibilityLabel="Amount" style={styles.input} />
      <View style={styles.wrap}>
        {EXPENSE_CATEGORIES.map((c) => (
          <Pill key={c} label={`${CAT_EMOJI[c]} ${c}`} on={category === c} onPress={() => setCategory(c)} />
        ))}
      </View>
      {extras.people.length > 1 ? (
        <>
          <Text style={styles.label}>Paid by</Text>
          <View style={styles.wrap}>
            {extras.people.map((p) => <Pill key={p.id} label={p.name} on={payer === p.id} onPress={() => setPaidBy(p.id)} />)}
          </View>
          <Text style={styles.label}>Split between {sharers.length ? '' : '(everyone)'}</Text>
          <View style={styles.wrap}>
            {extras.people.map((p) => (
              <Pill
                key={p.id}
                label={p.name}
                on={sharers.includes(p.id)}
                onPress={() => setSharers((cur) => (cur.includes(p.id) ? cur.filter((i) => i !== p.id) : [...cur, p.id]))}
              />
            ))}
          </View>
        </>
      ) : null}
      {stops.length ? (
        <>
          <Text style={styles.label}>For a stop (optional)</Text>
          <View style={styles.wrap}>
            {stops.map((st) => (
              <Pill
                key={st.attractionId}
                label={trip.byId.get(st.attractionId)?.name ?? st.attractionId}
                on={attractionId === st.attractionId}
                onPress={() => setAttractionId((cur) => (cur === st.attractionId ? undefined : st.attractionId))}
              />
            ))}
          </View>
        </>
      ) : null}
      {error ? <Text style={styles.err}>{error}</Text> : null}
      <Pressable onPress={add} style={[styles.btn, { alignSelf: 'flex-start', marginTop: 8, paddingHorizontal: 20 }]} accessibilityRole="button">
        <Text style={styles.btnText}>Add expense</Text>
      </Pressable>

      <Text style={styles.h}>Expenses ({extras.expenses.length})</Text>
      {extras.expenses.length === 0 ? <Text style={styles.sub}>Nothing yet. Add what you spend and it shows up here.</Text> : null}
      {extras.expenses.map((e) => (
        <View key={e.id} style={styles.exp}>
          <View style={{ flex: 1 }}>
            <Text style={styles.expTitle}>{CAT_EMOJI[e.category]} {e.title}</Text>
            <Text style={styles.sub}>
              {name(e.paidBy)} paid · {e.splitAmong.length ? `split ${e.splitAmong.map(name).join(', ')}` : 'split by everyone'}
              {e.attractionId ? ` · ${trip.byId.get(e.attractionId)?.name ?? ''}` : ''}
            </Text>
          </View>
          <Text style={styles.expAmt}>{money(e.amountCents)}</Text>
          <Pressable onPress={() => x.removeExpense(e.id)} accessibilityRole="button" accessibilityLabel={`Delete expense ${e.title}`}>
            <Text style={styles.x}>✕</Text>
          </Pressable>
        </View>
      ))}

      {extras.expenses.length ? (
        <>
          <Text style={styles.h}>By category</Text>
          {EXPENSE_CATEGORIES.filter((c) => s.byCategory[c]).map((c) => (
            <Text key={c} style={styles.line}>{CAT_EMOJI[c]} {c}: {money(s.byCategory[c]!)}</Text>
          ))}
        </>
      ) : null}

      {extras.people.length > 1 && extras.expenses.length ? (
        <>
          <Text style={styles.h}>Who owes whom</Text>
          {s.transfers.length === 0 ? <Text style={styles.line}>Everyone is even.</Text> : null}
          {s.transfers.map((t, i) => (
            <Text key={i} style={styles.line}>{name(t.from)} pays {name(t.to)} {money(t.cents)}</Text>
          ))}
        </>
      ) : null}
    </ScrollView>
  );
}

function Pill({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[styles.pill, on && styles.pillOn]} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
      <Text style={[styles.pillText, on && { color: '#fff' }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, paddingBottom: 48 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  title: { fontSize: 24, fontWeight: '800', color: colors.text },
  status: { marginTop: 6, fontSize: 15, color: colors.primary, fontWeight: '600' },
  near: { color: colors.warnText, backgroundColor: colors.warnBg, padding: 8, borderRadius: 8 },
  over: { color: colors.dangerText, backgroundColor: colors.dangerBg, padding: 8, borderRadius: 8 },
  h: { fontSize: 16, fontWeight: '700', color: colors.text, marginTop: 20, marginBottom: 8 },
  label: { fontSize: 13, fontWeight: '600', color: colors.muted, marginTop: 8, marginBottom: 4 },
  sub: { color: colors.muted, fontSize: 13, marginTop: 2 },
  row: { flexDirection: 'row', alignItems: 'center' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, color: colors.text, backgroundColor: '#fff', marginBottom: 8 },
  btn: { marginLeft: 8, marginBottom: 8, backgroundColor: colors.primary, borderRadius: 10, paddingHorizontal: 16, paddingVertical: 11 },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  pill: { borderWidth: 1, borderColor: colors.border, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 7, marginRight: 8, marginBottom: 8, backgroundColor: '#fff' },
  pillOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  pillText: { color: colors.text, fontSize: 14 },
  person: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: 16, paddingLeft: 10, marginRight: 8, marginBottom: 8 },
  personInput: { fontSize: 15, color: colors.text, minWidth: 50, paddingVertical: 6 },
  x: { color: colors.muted, fontSize: 16, paddingHorizontal: 10, paddingVertical: 6 },
  err: { color: colors.dangerText, backgroundColor: colors.dangerBg, borderRadius: 8, padding: 8, fontSize: 13, marginTop: 6 },
  exp: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  expTitle: { fontSize: 15, fontWeight: '600', color: colors.text },
  expAmt: { fontSize: 15, fontWeight: '700', color: colors.text, marginLeft: 8 },
  line: { fontSize: 15, color: colors.text, marginBottom: 4 },
});
