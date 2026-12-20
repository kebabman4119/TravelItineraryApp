/**
 * Spending for the trip day: add what you spend and see the running total, with an
 * optional budget that warns before you overspend. Kept deliberately simple (no
 * categories, people or splitting). Everything is saved on the device (works offline).
 */
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Text } from '../src/components/Text';

import { colors, fonts, space } from '../src/components/theme';
import { Button, Centered, CommitField, IconButton, Notice, Screen, SectionTitle, TextField, Toast } from '../src/components/ui';
import { COST_LINES, COST_LINE_LABEL, estimateDayCost, formatEstimate, planBudgetStatus } from '../src/core/dayCost';
import { budgetStatus, formatMoney, parseAmount, type Expense } from '../src/core/tripExtras';
import { useExtras } from '../src/state/ExtrasContext';
import { useTrip } from '../src/state/TripContext';

export default function Budget() {
  const trip = useTrip();
  const x = useExtras();
  const { extras } = x;
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string>();
  const [toast, setToast] = useState<string>();
  const [editingId, setEditingId] = useState<string>();
  const dismissToast = useCallback(() => setToast(undefined), []);

  const totalCents = useMemo(() => extras.expenses.reduce((n, e) => n + e.amountCents, 0), [extras.expenses]);
  const status = budgetStatus(totalCents, extras.budgetCents);
  const money = (c: number) => formatMoney(c, extras.currency);
  const cost = useMemo(() => (trip.plan ? estimateDayCost(trip.plan, trip.byId, extras.currency) : undefined), [trip.plan, trip.byId, extras.currency]);
  const about = (c: number) => formatEstimate(c, extras.currency);
  const planStatus = cost ? planBudgetStatus(cost, extras.budgetCents) : undefined;
  const budgetValue = extras.budgetCents ? (extras.budgetCents / 100).toFixed(2) : '';

  const add = () => {
    const cents = parseAmount(amount);
    if (!cents) return setError('Enter an amount greater than zero, like 12.50.');
    setError(undefined);
    x.addExpense({
      title: title.trim() || 'Expense',
      amountCents: cents,
      category: 'other',
      paidBy: extras.people[0].id,
      splitAmong: [],
    });
    setToast(`Added ${money(cents)}${title.trim() ? ` for ${title.trim()}` : ''}.`);
    setTitle('');
    setAmount('');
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
      <Text style={styles.title} accessibilityRole="header">{money(totalCents)}</Text>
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

      {cost ? (
        <View style={styles.plan} accessibilityLabel={`Plan estimate about ${about(cost.totalCents)}`}>
          <Text style={styles.planHead}>Today’s plan costs about {about(cost.totalCents)}</Text>
          <Text style={styles.sub}>
            {COST_LINES.filter((k) => cost.lines[k] > 0)
              .map((k) => `${COST_LINE_LABEL[k]} ${about(cost.lines[k])}`)
              .join(' · ') || 'Every stop is free and you walk everywhere.'}
          </Text>
          {planStatus && planStatus.state !== 'none' ? (
            <Text
              style={[styles.status, planStatus.state === 'over' && styles.over, planStatus.state === 'near' && styles.near]}
              accessibilityRole={planStatus.state === 'over' ? 'alert' : undefined}
            >
              {planStatus.state === 'over'
                ? `The plan goes over your budget by about ${about(-planStatus.remaining)}`
                : planStatus.state === 'near'
                  ? `The plan uses almost all of your budget`
                  : `The plan fits your budget, with about ${about(planStatus.remaining)} to spare`}
            </Text>
          ) : null}
          <Text style={styles.fine}>
            A rough guess for one person from each place’s price level, meal stops and rides
            {cost.scaled ? '' : ', at US or euro price levels (set the currency below for a local guess)'}. Real prices vary.
          </Text>
        </View>
      ) : null}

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
      {error ? (
        <Notice tone="danger" alert>
          {error}
        </Notice>
      ) : null}
      <Button title="Add expense" onPress={add} disabled={!amount.trim()} style={{ marginTop: space.md }} />

      <SectionTitle>Expenses ({extras.expenses.length})</SectionTitle>
      {extras.expenses.length === 0 ? <Text style={styles.empty}>Nothing yet. Add what you spend and it shows up here.</Text> : null}
      {extras.expenses.map((e) =>
        editingId === e.id ? (
          <ExpenseEditor
            key={e.id}
            expense={e}
            currency={extras.currency}
            onSave={(patch) => {
              x.updateExpense(e.id, patch);
              setEditingId(undefined);
              setToast(`Saved ${money(patch.amountCents)}${patch.title !== 'Expense' ? ` for ${patch.title}` : ''}.`);
            }}
            onCancel={() => setEditingId(undefined)}
          />
        ) : (
          <View key={e.id} style={styles.exp}>
            <View style={{ flex: 1 }}>
              <Text style={styles.expTitle}>{e.title}</Text>
            </View>
            <Text style={styles.expAmt}>{money(e.amountCents)}</Text>
            <IconButton label={`Edit expense ${e.title}`} icon="pencil" onPress={() => setEditingId(e.id)} />
            <IconButton label={`Delete expense ${e.title}`} icon="x" onPress={() => x.removeExpense(e.id)} />
          </View>
        ),
      )}

      <SectionTitle style={{ marginTop: space.xxl }}>Budget</SectionTitle>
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


    </Screen>
  );
}

/** Edits one expense in place: its amount and what it was for. */
function ExpenseEditor({
  expense,
  currency,
  onSave,
  onCancel,
}: {
  expense: Expense;
  currency: string;
  onSave: (patch: { title: string; amountCents: number }) => void;
  onCancel: () => void;
}) {
  const [amount, setAmount] = useState((expense.amountCents / 100).toFixed(2));
  const [title, setTitle] = useState(expense.title === 'Expense' ? '' : expense.title);
  const [error, setError] = useState<string>();
  const save = () => {
    const cents = parseAmount(amount);
    if (!cents) return setError('Enter an amount greater than zero, like 12.50.');
    onSave({ title: title.trim() || 'Expense', amountCents: cents });
  };
  return (
    <View style={styles.editor} accessibilityLabel={`Editing expense ${expense.title}`}>
      <View style={[styles.row, { alignItems: 'flex-start' }]}>
        <TextField
          label={`Amount (${currency || 'any currency'})`}
          containerStyle={{ width: 140 }}
          value={amount}
          onChangeText={setAmount}
          keyboardType="decimal-pad"
          accessibilityLabel="Edit amount"
          onSubmitEditing={save}
          autoFocus
        />
        <TextField
          label="What for? (optional)"
          containerStyle={{ flex: 1, marginLeft: space.sm }}
          value={title}
          onChangeText={setTitle}
          accessibilityLabel="Edit what the expense was for"
          onSubmitEditing={save}
        />
      </View>
      {error ? (
        <Notice tone="danger" alert>
          {error}
        </Notice>
      ) : null}
      <View style={[styles.row, { marginTop: space.md }]}>
        <Button title="Save changes" onPress={save} disabled={!amount.trim()} style={{ flex: 1 }} />
        <Button title="Cancel" variant="outline" onPress={onCancel} style={{ flex: 1, marginLeft: space.sm }} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  editor: { paddingVertical: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  kicker: { fontSize: 13, fontWeight: '700', color: colors.muted, textTransform: 'uppercase', letterSpacing: 0.6 },
  title: { fontSize: 34, fontFamily: fonts.display, color: colors.text, marginTop: 2 },
  empty: { color: colors.muted, fontSize: 15 },
  status: { marginTop: 6, fontSize: 15, color: colors.primary, fontWeight: '600' },
  near: { color: colors.warnText, backgroundColor: colors.warnBg, padding: 8, borderRadius: 8 },
  over: { color: colors.dangerText, backgroundColor: colors.dangerBg, padding: 8, borderRadius: 8 },
  plan: { marginTop: space.lg, padding: space.md, borderRadius: 12, backgroundColor: colors.card, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  planHead: { fontSize: 16, fontWeight: '700', color: colors.text },
  fine: { color: colors.muted, fontSize: 12, marginTop: space.sm },
  sub: { color: colors.muted, fontSize: 13, marginTop: 2 },
  row: { flexDirection: 'row', alignItems: 'center' },
  exp: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  expTitle: { fontSize: 15, fontWeight: '600', color: colors.text },
  expAmt: { fontSize: 15, fontWeight: '700', color: colors.text, marginLeft: space.sm },
});
