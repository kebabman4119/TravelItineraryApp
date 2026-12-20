/**
 * Notes, links, checklists, people, expenses, budget and reservations for the
 * current trip day. Saved on the device as you type, so it all works offline.
 * The logic lives in src/core/tripExtras.ts; this file only wires it to React.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import {
  emptyExtras, emptyNote, newId, noteIsEmpty, sanitizeExtras,
  type Expense, type Person, type Reservation, type StopNote, type TripExtras,
} from '../core/tripExtras';
import { currencyForCountry } from '../core/dayCost';
import { loadJson, saveJson, StorageKeys } from '../services/storage';
import { useTrip } from './TripContext';

interface ExtrasState {
  extras: TripExtras;
  /** False until the saved copy for this trip day has been read. */
  ready: boolean;
  noteFor: (attractionId: string) => StopNote;
  setNote: (attractionId: string, note: StopNote) => void;
  addPerson: (name: string) => void;
  renamePerson: (id: string, name: string) => void;
  removePerson: (id: string) => boolean;
  addExpense: (e: Omit<Expense, 'id'>) => void;
  /** Changes an existing expense in place; its id and position stay the same. */
  updateExpense: (id: string, patch: Partial<Omit<Expense, 'id'>>) => void;
  removeExpense: (id: string) => void;
  setBudget: (cents?: number) => void;
  setCurrency: (currency: string) => void;
  addReservation: (r: Omit<Reservation, 'id'>) => void;
  /** Changes an existing reservation in place; its id stays the same. */
  updateReservation: (id: string, patch: Partial<Omit<Reservation, 'id'>>) => void;
  removeReservation: (id: string) => void;
}

const Ctx = createContext<ExtrasState | undefined>(undefined);

export function ExtrasProvider({ children }: { children: ReactNode }) {
  const { settings, data } = useTrip();
  const key = settings ? StorageKeys.extras(settings.destinationId, settings.date) : undefined;
  const [extras, setExtras] = useState<TripExtras>(emptyExtras());
  const [ready, setReady] = useState(false);
  const loadedKey = useRef<string | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    setReady(false);
    if (!key) {
      setExtras(emptyExtras());
      return;
    }
    loadJson<unknown>(key).then((raw) => {
      if (cancelled) return;
      const e = sanitizeExtras(raw);
      // A new trip day starts with the city's currency, or the country's usual one for searched cities.
      const cityCurrency = data?.destination.currency || currencyForCountry(data?.destination.country);
      if (!raw && cityCurrency) e.currency = cityCurrency;
      loadedKey.current = key;
      setExtras(e);
      setReady(true);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const update = useCallback(
    (fn: (e: TripExtras) => TripExtras) => {
      setExtras((prev) => {
        const next = fn(prev);
        if (key && loadedKey.current === key) void saveJson(key, next);
        return next;
      });
    },
    [key],
  );

  const value = useMemo<ExtrasState>(
    () => ({
      extras,
      ready,
      noteFor: (id) => extras.notes[id] ?? emptyNote(),
      setNote: (id, note) =>
        update((e) => {
          const notes = { ...e.notes };
          if (noteIsEmpty(note)) delete notes[id];
          else notes[id] = note;
          return { ...e, notes };
        }),
      addPerson: (name) => {
        const n = name.trim();
        if (n) update((e) => ({ ...e, people: [...e.people, { id: newId('p'), name: n } as Person] }));
      },
      renamePerson: (id, name) => {
        const n = name.trim();
        if (n) update((e) => ({ ...e, people: e.people.map((p) => (p.id === id ? { ...p, name: n } : p)) }));
      },
      removePerson: (id) => {
        // Someone who paid for or shares an expense stays, so the numbers never lose a person.
        const inUse = extras.expenses.some((x) => x.paidBy === id || x.splitAmong.includes(id));
        if (inUse || extras.people.length <= 1) return false;
        update((e) => ({ ...e, people: e.people.filter((p) => p.id !== id) }));
        return true;
      },
      addExpense: (x) => update((e) => ({ ...e, expenses: [...e.expenses, { ...x, id: newId('x') }] })),
      updateExpense: (id, patch) =>
        update((e) => ({ ...e, expenses: e.expenses.map((x) => (x.id === id ? { ...x, ...patch, id } : x)) })),
      removeExpense: (id) => update((e) => ({ ...e, expenses: e.expenses.filter((x) => x.id !== id) })),
      setBudget: (cents) => update((e) => ({ ...e, budgetCents: cents })),
      setCurrency: (currency) => update((e) => ({ ...e, currency: currency.trim().slice(0, 4) })),
      addReservation: (r) => update((e) => ({ ...e, reservations: [...e.reservations, { ...r, id: newId('r') }] })),
      updateReservation: (id, patch) =>
        update((e) => ({ ...e, reservations: e.reservations.map((r) => (r.id === id ? { ...r, ...patch, id } : r)) })),
      removeReservation: (id) => update((e) => ({ ...e, reservations: e.reservations.filter((r) => r.id !== id) })),
    }),
    [extras, ready, update],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useExtras(): ExtrasState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useExtras must be used inside ExtrasProvider');
  return v;
}
