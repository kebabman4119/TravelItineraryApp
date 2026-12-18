/**
 * Budget and expenses for the trip day: add what you spend, split it between
 * people, see who owes whom. Everything is saved on the device (works offline).
 */
import { useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { colors, space } from '../src/components/theme';
import { Button, Centered, CommitField, IconButton, Pill, Screen, TextField } from '../src/components/ui';
import {
  budgetStatus, EXPENSE_CATEGORIES, formatMoney, parseAmount, settle, type ExpenseCategory,
} from '../src/core/tripExtras';
import { useExtras } from '../src/state/ExtrasContext';
import { useTrip } from '../src/state/TripContext';

const CAT_LABEL: Record<ExpenseCategory, string> = { food: 'Food', tickets: 'Tickets', transport: 'Transport', shopping: 'Shopping', lodging: 'Lodging', other: 'Other' };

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
  const [personName, setPersonName] = useState('');
  const [error, setError] = useState<string>();

  const s = useMemo(() => settle(extras.expenses, extras.people), [extras.expenses, extras.people]);
  const status = budgetStatus(s.totalCents, extras.budgetCents);
  const money = (c: number) => formatMoney(c, extras.currency);
  const name = (id: string) => extras.people.find((p) => p.id === id)?.name ?? 'Someone';
  const payer = extras.people.some((p) => p.id === paidBy) ? paidBy! : extras.people[0].id;
  const stops = trip.plan?.stops ?? [];
  const budgetValue = extras.budgetCents ? (extras.budgetCents / 100).toFixed(2) : '';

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

  if (!trip.ready) {
    return (
      <Centered>
        <ActivityIndicator />
      </Centered>
    );
  }
  if (!trip.settings) {
    return (
      <Centered>
        <Text style={styles.sub}>Set up a trip first, then come back to track spending.</Text>
      </Centered>
    );
  }

  return (
    <Screen>
      <Text style={styles.title}>Spent: {money(s.totalCents)}</Text>
      {status.state !== 'none' ? (
        <Text
          style={[styles.status, status.state === 'over' && styles.over, status.state === 'near' && styles.near]}
          accessibilityRole={status.state === 'over' ? 'alert' : undefined}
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
        <TextField
          value={extras.currency}
          onChangeText={x.setCurrency}
          placeholder="EUR"
          autoCapitalize="characters"
          maxLength={4}
          accessibilityLabel="Currency"
          style={{ width: 80 }}
        />
        <CommitField
          value={budgetValue}
          onCommit={(text) => {
            if (!text.trim()) return x.setBudget(undefined);
            const c = parseAmount(text);
            if (c) {
              setError(undefined);
              x.setBudget(c);
            } else setError('Enter the budget as a number, like 150 or 150.50.');
          }}
          placeholder="Total budget, e.g. 150"
          keyboardType="decimal-pad"
          returnKeyType="done"
          accessibilityLabel="Total budget"
          style={{ flex: 1, marginLeft: space.sm }}
        />
      </View>

      <Text style={styles.h}>People</Text>
      <View style={styles.wrap}>
        {extras.people.map((p) => (
          <View key={p.id} style={styles.person}>
            <CommitField
              value={p.name}
              onCommit={(text) => x.renamePerson(p.id, text)}
              accessibilityLabel={`Name of ${p.name}`}
              style={styles.personInput}
            />
            {extras.people.length > 1 ? (
              <IconButton
                label={`Remove ${p.name}`}
                glyph="✕"
                onPress={() => {
                  if (!x.removePerson(p.id)) setError(`${p.name} is part of an expense, so can't be removed. Delete or edit those expenses first.`);
                }}
              />
            ) : null}
          </View>
        ))}
      </View>
      <View style={styles.row}>
        <TextField
          value={personName}
          onChangeText={setPersonName}
          onSubmitEditing={() => { x.addPerson(personName); setPersonName(''); }}
          placeholder="Add a person"
          accessibilityLabel="Add a person"
          style={{ flex: 1 }}
        />
        <Button title="Add" small onPress={() => { x.addPerson(personName); setPersonName(''); }} style={{ marginLeft: space.sm, marginBottom: space.sm }} />
      </View>

      <Text style={styles.h}>Add an expense</Text>
      <TextField value={title} onChangeText={setTitle} placeholder="What for? (optional)" accessibilityLabel="Expense description" />
      <TextField value={amount} onChangeText={setAmount} placeholder="Amount" keyboardType="decimal-pad" accessibilityLabel="Amount" />
      <View style={styles.wrap}>
        {EXPENSE_CATEGORIES.map((c) => (
          <Pill key={c} label={CAT_LABEL[c]} on={category === c} onPress={() => setCategory(c)} />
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
      <Button title="Add expense" onPress={add} style={{ alignSelf: 'flex-start', marginTop: space.sm }} />

      <Text style={styles.h}>Expenses ({extras.expenses.length})</Text>
      {extras.expenses.length === 0 ? <Text style={styles.sub}>Nothing yet. Add what you spend and it shows up here.</Text> : null}
      {extras.expenses.map((e) => (
        <View key={e.id} style={styles.exp}>
          <View style={{ flex: 1 }}>
            <Text style={styles.expTitle}>{e.title} <Text style={styles.sub}>· {CAT_LABEL[e.category]}</Text></Text>
            <Text style={styles.sub}>
              {name(e.paidBy)} paid · {e.splitAmong.length ? `split ${e.splitAmong.map(name).join(', ')}` : 'split by everyone'}
              {e.attractionId ? ` · ${trip.byId.get(e.attractionId)?.name ?? ''}` : ''}
            </Text>
          </View>
          <Text style={styles.expAmt}>{money(e.amountCents)}</Text>
          <IconButton label={`Delete expense ${e.title}`} glyph="✕" onPress={() => x.removeExpense(e.id)} />
        </View>
      ))}

      {extras.expenses.length ? (
        <>
          <Text style={styles.h}>By category</Text>
          {EXPENSE_CATEGORIES.filter((c) => s.byCategory[c]).map((c) => (
            <Text key={c} style={styles.line}>{CAT_LABEL[c]}: {money(s.byCategory[c]!)}</Text>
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
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 24, fontWeight: '800', color: colors.text },
  status: { marginTop: 6, fontSize: 15, color: colors.primary, fontWeight: '600' },
  near: { color: colors.warnText, backgroundColor: colors.warnBg, padding: 8, borderRadius: 8 },
  over: { color: colors.dangerText, backgroundColor: colors.dangerBg, padding: 8, borderRadius: 8 },
  h: { fontSize: 17, fontWeight: '700', color: colors.text, marginTop: 24, marginBottom: space.sm },
  label: { fontSize: 13, fontWeight: '600', color: colors.muted, marginTop: space.sm, marginBottom: space.xs },
  sub: { color: colors.muted, fontSize: 13, marginTop: 2 },
  row: { flexDirection: 'row', alignItems: 'center' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  person: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: 22, paddingLeft: 12, marginRight: space.sm, marginBottom: space.sm },
  personInput: { fontSize: 15, minWidth: 60, paddingVertical: 6, paddingHorizontal: 0, marginBottom: 0, borderWidth: 0 },
  err: { color: colors.dangerText, backgroundColor: colors.dangerBg, borderRadius: 8, padding: 8, fontSize: 13, marginTop: 6 },
  exp: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  expTitle: { fontSize: 15, fontWeight: '600', color: colors.text },
  expAmt: { fontSize: 15, fontWeight: '700', color: colors.text, marginLeft: space.sm },
  line: { fontSize: 15, color: colors.text, marginBottom: 4 },
});
