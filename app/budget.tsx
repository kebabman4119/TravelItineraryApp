/**
 * Budget and expenses for the trip day: add what you spend, split it between
 * people, see who owes whom. Everything is saved on the device (works offline).
 */
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Text } from '../src/components/Text';

import { colors, fonts, space } from '../src/components/theme';
import { Button, Centered, CommitField, IconButton, Notice, Pill, Screen, SectionTitle, TextField, Toast } from '../src/components/ui';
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
  const [toast, setToast] = useState<string>();
  const dismissToast = useCallback(() => setToast(undefined), []);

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
    setToast(`Added ${money(cents)}${title.trim() ? ` for ${title.trim()}` : ''}.`);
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
        <Text style={[styles.sub, { textAlign: 'center', fontSize: 15 }]}>Set up a trip first, then come back to track spending.</Text>
      </Centered>
    );
  }

  return (
    <Screen overlay={<Toast message={toast} onDismiss={dismissToast} />}>
      <Text style={styles.kicker}>Spent so far</Text>
      <Text style={styles.title} accessibilityRole="header">{money(s.totalCents)}</Text>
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
        <Text style={styles.sub}>No budget set. Add one at the bottom if you want a warning before you overspend.</Text>
      )}

      <SectionTitle>Add an expense</SectionTitle>
      <View style={[styles.row, { alignItems: 'flex-start' }]}>
        <TextField
          label={`Amount (${extras.currency || 'any currency'})`}
          containerStyle={{ width: 140 }}
          value={amount}
          onChangeText={setAmount}
          placeholder="12.50"
          keyboardType="decimal-pad"
          onSubmitEditing={add}
        />
        <TextField
          label="What for? (optional)"
          containerStyle={{ flex: 1, marginLeft: space.sm }}
          value={title}
          onChangeText={setTitle}
          placeholder="Lunch, tickets…"
          accessibilityLabel="What the expense was for"
          onSubmitEditing={add}
        />
      </View>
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
      {error ? (
        <Notice tone="danger" alert>
          {error}
        </Notice>
      ) : null}
      <Button title="Add expense" onPress={add} disabled={!amount.trim()} style={{ marginTop: space.md }} />

      <SectionTitle>Expenses ({extras.expenses.length})</SectionTitle>
      {extras.expenses.length === 0 ? <Text style={styles.empty}>Nothing yet. Add what you spend and it shows up here.</Text> : null}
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
          <IconButton label={`Delete expense ${e.title}`} icon="x" onPress={() => x.removeExpense(e.id)} />
        </View>
      ))}

      {extras.expenses.length ? (
        <>
          <SectionTitle>By category</SectionTitle>
          {EXPENSE_CATEGORIES.filter((c) => s.byCategory[c]).map((c) => (
            <Text key={c} style={styles.line}>{CAT_LABEL[c]}: {money(s.byCategory[c]!)}</Text>
          ))}
        </>
      ) : null}

      {extras.people.length > 1 && extras.expenses.length ? (
        <>
          <SectionTitle>Who owes whom</SectionTitle>
          {s.transfers.length === 0 ? <Text style={styles.line}>Everyone is even.</Text> : null}
          {s.transfers.map((t, i) => (
            <Text key={i} style={styles.line}>{name(t.from)} pays {name(t.to)} {money(t.cents)}</Text>
          ))}
        </>
      ) : null}
      <SectionTitle style={{ marginTop: space.xxl }}>Budget and people</SectionTitle>
      <View style={styles.row}>
        <TextField
          label="Currency"
          containerStyle={{ width: 88 }}
          value={extras.currency}
          onChangeText={x.setCurrency}
          placeholder="EUR"
          autoCapitalize="characters"
          maxLength={4}
        />
        <CommitField
          value={budgetValue}
          onCommit={(text) => {
            if (!text.trim()) return x.setBudget(undefined);
            const c = parseAmount(text);
            if (c) {
              setError(undefined);
              x.setBudget(c);
            } else setToast('Enter the budget as a number, like 150 or 150.50.');
          }}
          label="Total budget (optional)"
          containerStyle={{ flex: 1, marginLeft: space.sm }}
          placeholder="e.g. 150"
          keyboardType="decimal-pad"
          returnKeyType="done"
          accessibilityLabel="Total budget"
        />
      </View>

      <Text style={styles.label}>People sharing costs</Text>
      <View style={styles.wrap}>
        {extras.people.map((p) => (
          <View key={p.id} style={[styles.person, extras.people.length > 1 ? null : { paddingRight: 12 }]}>
            <CommitField
              value={p.name}
              onCommit={(text) => x.renamePerson(p.id, text)}
              accessibilityLabel={`Name of ${p.name}`}
              style={styles.personInput}
            />
            {extras.people.length > 1 ? (
              <IconButton
                label={`Remove ${p.name}`}
                icon="x"
                onPress={() => {
                  if (!x.removePerson(p.id)) setToast(`${p.name} is part of an expense, so can’t be removed. Delete those expenses first.`);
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
        <Button
          title="Add"
          small
          variant="outline"
          disabled={!personName.trim()}
          onPress={() => { x.addPerson(personName); setPersonName(''); }}
          style={{ marginLeft: space.sm, marginBottom: space.sm }}
        />
      </View>

    </Screen>
  );
}

const styles = StyleSheet.create({
  kicker: { fontSize: 13, fontWeight: '700', color: colors.muted, textTransform: 'uppercase', letterSpacing: 0.6 },
  title: { fontSize: 34, fontFamily: fonts.display, color: colors.text, marginTop: 2 },
  empty: { color: colors.muted, fontSize: 15 },
  status: { marginTop: 6, fontSize: 15, color: colors.primary, fontWeight: '600' },
  near: { color: colors.warnText, backgroundColor: colors.warnBg, padding: 8, borderRadius: 8 },
  over: { color: colors.dangerText, backgroundColor: colors.dangerBg, padding: 8, borderRadius: 8 },
  label: { fontSize: 13, fontWeight: '600', color: colors.muted, marginTop: space.md, marginBottom: space.xs },
  sub: { color: colors.muted, fontSize: 13, marginTop: 2 },
  row: { flexDirection: 'row', alignItems: 'center' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  person: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: 22, paddingLeft: 12, marginRight: space.sm, marginBottom: space.sm },
  personInput: { fontSize: 15, width: 110, paddingVertical: 6, paddingHorizontal: 0, marginBottom: 0, borderWidth: 0 },
  exp: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  expTitle: { fontSize: 15, fontWeight: '600', color: colors.text },
  expAmt: { fontSize: 15, fontWeight: '700', color: colors.text, marginLeft: space.sm },
  line: { fontSize: 15, color: colors.text, marginBottom: 4 },
});
