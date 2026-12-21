/**
 * App-wide trip state: settings from setup, the loaded destination data, the
 * preference profile and the rain flag. Persists settings and swipes locally.
 * All decision logic lives in src/core; this file only wires it to React.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { keepTop, rankDeck, type RankedCard } from '../core/deck';
import { LIVE_START_ID } from '../core/live';
import { buildItinerary, DEFAULT_SUNSET_MINUTES, swapOptions as listSwapOptions, type SwapOption } from '../core/scheduler';
import { sunsetMinutesAt } from '../core/sun';
import {
  applySwipe,
  createProfile,
  eligibleForTrip,
  rebuildProfile,
  scoreContextFrom,
  undoLastSwipe,
} from '../core/scoring';
import type { Attraction, Category, Itinerary, NeighborhoodFeature, PreferenceProfile, SwipeDecision, TransitRide, TripSettings } from '../core/types';
import { isEnriching, loadDestinationData, subscribeLiveUpdates, subscribePhotoUpdates, type DestinationData } from '../data/sources';
import { loadSavedStreetRoutes, saveStreetRoutes } from '../services/streetRoutes';
import type { StreetLeg } from '../core/streetRoutes';
import { loadSavedTransitRides, saveTransitRides } from '../services/transitRides';
import { loadJson, saveJson, StorageKeys, tripKey } from '../services/storage';
import { sameSavedDay, upsertSavedDay, type SavedDay } from '../core/savedDays';
import { fetchRainForecast, type RainForecast } from '../services/weather';
import { properNames, properPointName } from '../core/properName';

interface TripState {
  ready: boolean;
  settings?: TripSettings;
  data?: DestinationData;
  profile: PreferenceProfile;
  rain: RainForecast;
  /** Remaining cards, best first, re-ranked after every swipe. */
  deck: RankedCard[];
  byId: Map<string, Attraction>;
  neighborhoodOf: (a: Attraction) => NeighborhoodFeature | undefined;
  startTrip: (settings: TripSettings) => Promise<void>;
  setInterests: (interests: Category[]) => void;
  swipe: (attraction: Attraction, decision: SwipeDecision) => void;
  undo: () => void;
  /** Sunset from Open-Meteo, or the 19:00 fallback. */
  sunsetMinutes: number;
  /** The day plan for the current likes and edits, built once here and shared by every screen. */
  plan: Itinerary | undefined;
  pinnedIds: string[];
  removedIds: string[];
  swapIn: (attractionId: string) => void;
  removeStop: (attractionId: string) => void;
  restoreStop: (attractionId: string) => void;
  /** The user's own stop order, once they've reordered. */
  manualOrder?: string[];
  /** Move a stop one place earlier (-1) or later (+1) in the given plan. */
  moveStop: (plan: Itinerary, attractionId: string, dir: -1 | 1) => void;
  /** Replace a stop with the next-best option. Returns the replacement's name, if any. */
  /**
   * Swap a stop for `replacementId`, or for the next-best option when none is given.
   * Returns the new place's name, or undefined if nothing fit and the stop was removed.
   */
  swapStop: (plan: Itinerary, attractionId: string, replacementId?: string) => string | undefined;
  /** What a stop could be swapped for, best first (liked places that didn't fit, then new ones). */
  swapOptions: (plan: Itinerary, attractionId: string) => SwapOption[];
  resetOrder: () => void;
  /** Undo the last plan edit (remove, swap, move, skip, add back). Returns false if there is nothing to undo. */
  undoEdit: () => boolean;
  /** Street walking routes fetched so far, by streetKey. They replace the straight-line estimates. */
  streetLegs: ReadonlyMap<string, StreetLeg>;
  addStreetLegs: (entries: [string, StreetLeg][]) => void;
  /** Real transit rides looked up so far, by transitKey (null: no direct line). They replace the transit/taxi estimates. */
  transitRides: ReadonlyMap<string, TransitRide | null>;
  addTransitRides: (entries: [string, TransitRide | null][]) => void;
  /** Live mode: stops the user has ticked off. */
  doneIds: string[];
  /** Live mode: when the user left each stop (local HH:MM), plus LIVE_START_ID for setting off. */
  doneAt: Readonly<Record<string, string>>;
  /** Tick a stop off (or set off from the start) at local time `at`. */
  markDone: (attractionId: string, at: string) => void;
  /** Take a tick back. */
  undoDone: (attractionId: string) => void;
  /** Drop later stops to catch up, keeping the current order. */
  skipStops: (plan: Itinerary, attractionIds: string[]) => void;
  /** When the plan and data were last saved on the device (ISO), for "works offline". */
  savedAt?: string;
  /** True if the last attempt to save the plan on this device failed. */
  saveFailed: boolean;
  /** True if destination data came from the device cache because loading failed. */
  usingCachedData: boolean;
  /** Every planned day kept on this device, newest change first (live days aren't kept). */
  savedDays: SavedDay[];
  /** Make a saved day the current one again, with its likes and edits. */
  openSavedDay: (key: string) => Promise<void>;
  deleteSavedDay: (key: string) => void;
  /** A searched city is still loading restaurants and neighborhoods in the background. */
  cityEnriching: boolean;
}

interface SavedEdits {
  key: string;
  pinnedIds: string[];
  removedIds: string[];
  manualOrder?: string[];
}
interface SavedProgress {
  key: string;
  doneIds: string[];
  doneAt?: Record<string, string>;
}

/** Load a destination; on failure (e.g. a live source with no signal) use the last saved copy. */
async function loadWithCache(destinationId: string): Promise<{ data: DestinationData; cached: boolean }> {
  try {
    const data = await loadDestinationData(destinationId);
    // Live cities already keep their own saved copy (see data/sources/live).
    if (data.destination.origin !== 'osm') saveJson(StorageKeys.destination(destinationId), data);
    return { data, cached: false };
  } catch (e) {
    const saved = await loadJson<DestinationData>(StorageKeys.destination(destinationId));
    if (saved) return { data: properNames(saved), cached: true };
    throw e;
  }
}

/** Live forecast when there's signal; otherwise the last one saved for this trip. */
async function forecastWithCache(d: DestinationData['destination'], s: TripSettings): Promise<RainForecast> {
  const key = StorageKeys.weather(d.id, s.date);
  const live = await fetchRainForecast(d, s);
  if (live.maxProbability !== undefined || live.sunsetMinutes !== undefined) {
    saveJson(key, live);
    return live;
  }
  return (await loadJson<RainForecast>(key)) ?? live;
}

const TripContext = createContext<TripState | null>(null);

export function TripProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [settings, setSettings] = useState<TripSettings>();
  const [data, setData] = useState<DestinationData>();
  const [profile, setProfile] = useState<PreferenceProfile>(createProfile());
  const [rain, setRain] = useState<RainForecast>({ rainExpected: false });
  const [pinnedIds, setPinnedIds] = useState<string[]>([]);
  const [removedIds, setRemovedIds] = useState<string[]>([]);
  const [manualOrder, setManualOrder] = useState<string[]>();
  const [doneAt, setDoneAt] = useState<Record<string, string>>({});
  const doneIds = useMemo(() => Object.keys(doneAt).filter((k) => k !== LIVE_START_ID), [doneAt]);
  const [streetLegs, setStreetLegs] = useState<ReadonlyMap<string, StreetLeg>>(new Map());
  const [transitRides, setTransitRides] = useState<ReadonlyMap<string, TransitRide | null>>(new Map());
  const [savedAt, setSavedAt] = useState<string>();
  const [saveFailed, setSaveFailed] = useState(false);
  const [usingCachedData, setUsingCachedData] = useState(false);
  const [cityEnriching, setCityEnriching] = useState(false);
  const [savedDays, setSavedDays] = useState<SavedDay[]>([]);
  const loadSeq = useRef(0);
  // The plan edits as of the last render, and the one before the latest edit, for Undo.
  const editsNow = useRef<{ pinnedIds: string[]; removedIds: string[]; manualOrder?: string[] }>({ pinnedIds: [], removedIds: [] });
  const editsBefore = useRef<typeof editsNow.current | undefined>(undefined);

  editsNow.current = { pinnedIds, removedIds, manualOrder };
  const rememberEdits = useCallback(() => {
    editsBefore.current = editsNow.current;
  }, []);
  const undoEdit = useCallback(() => {
    const e = editsBefore.current;
    if (!e) return false;
    editsBefore.current = undefined;
    setPinnedIds(e.pinnedIds);
    setRemovedIds(e.removedIds);
    setManualOrder(e.manualOrder);
    return true;
  }, []);

  const byId = useMemo(() => new Map((data?.attractions ?? []).map((a) => [a.id, a])), [data]);

  const load = useCallback(async (s: TripSettings, swipes: PreferenceProfile['swipes'] = [], restore = false) => {
    const seq = ++loadSeq.current;
    const { data: d, cached } = await loadWithCache(s.destinationId);
    const key = tripKey(s);
    const edits = restore ? await loadJson<SavedEdits>(StorageKeys.edits) : undefined;
    const progress = restore ? await loadJson<SavedProgress>(StorageKeys.progress) : undefined;
    if (seq !== loadSeq.current) return;
    const map = new Map(d.attractions.map((a) => [a.id, a]));
    setSettings(s);
    setData(d);
    setUsingCachedData(cached);
    setProfile(rebuildProfile(s.interests, swipes, map));
    setRain({ rainExpected: false });
    const sameTrip = edits?.key === key;
    setPinnedIds(sameTrip ? edits!.pinnedIds : []);
    setRemovedIds(sameTrip ? edits!.removedIds : []);
    setManualOrder(sameTrip ? edits!.manualOrder : undefined);
    setDoneAt(progress?.key === key && progress.doneAt ? progress.doneAt : {});
    forecastWithCache(d.destination, s).then((r) => {
      if (seq === loadSeq.current) setRain(r);
    });
  }, []);

  useEffect(() => {
    loadSavedStreetRoutes().then((saved) => setStreetLegs((cur) => (cur.size ? new Map([...saved, ...cur]) : saved)));
  }, []);
  useEffect(() => {
    loadSavedTransitRides().then((saved) => setTransitRides((cur) => (cur.size ? new Map([...saved, ...cur]) : saved)));
  }, []);
  const addTransitRides = useCallback((entries: [string, TransitRide | null][]) => {
    if (!entries.length) return;
    setTransitRides((cur) => {
      const next = new Map(cur);
      entries.forEach(([k, v]) => {
        next.delete(k);
        next.set(k, v);
      });
      saveTransitRides(next);
      return next;
    });
  }, []);
  const addStreetLegs = useCallback((entries: [string, StreetLeg][]) => {
    if (!entries.length) return;
    setStreetLegs((cur) => {
      const next = new Map(cur);
      entries.forEach(([k, v]) => {
        next.delete(k);
        next.set(k, v);
      });
      saveStreetRoutes(next);
      return next;
    });
  }, []);

  // A searched city finishes loading restaurants and neighborhoods after it became usable:
  // swap the new data in (place ids are stable, so swipes and likes stay valid).
  const destId = settings?.destinationId;
  useEffect(() => {
    if (!destId) return;
    setCityEnriching(isEnriching(destId));
    // Photos found in the background: swap them in the same way.
    const offPhotos = subscribePhotoUpdates((id) => {
      if (id === destId) loadDestinationData(id).then((d) => setData((cur) => (cur?.destination.id === id ? d : cur))).catch(() => undefined);
    });
    const offLive = subscribeLiveUpdates((id) => {
      if (id !== destId) return;
      const busy = isEnriching(id);
      setCityEnriching(busy);
      if (!busy) loadDestinationData(id).then((d) => setData((cur) => (cur?.destination.id === id ? d : cur))).catch(() => undefined);
    });
    return () => {
      offPhotos();
      offLive();
    };
  }, [destId]);

  // Restore the last trip on launch.
  useEffect(() => {
    (async () => {
      setSavedDays((await loadJson<SavedDay[]>(StorageKeys.savedDays)) ?? []);
      const s = await loadJson<TripSettings>(StorageKeys.trip);
      const p = await loadJson<PreferenceProfile>(StorageKeys.profile);
      if (s) {
        s.startPointName = properPointName(s.startPointName);
        if (s.deadline) s.deadline.returnPointName = properPointName(s.deadline.returnPointName);
        try {
          await load(s, p?.swipes ?? [], true);
        } catch {
          /* destination no longer exists: start fresh */
        }
      }
      setReady(true);
    })();
  }, [load]);

  useEffect(() => {
    if (ready && settings) saveJson(StorageKeys.trip, settings);
  }, [ready, settings]);
  useEffect(() => {
    if (ready) saveJson(StorageKeys.profile, profile);
  }, [ready, profile]);
  useEffect(() => {
    if (ready && settings) saveJson<SavedEdits>(StorageKeys.edits, { key: tripKey(settings), pinnedIds, removedIds, manualOrder });
  }, [ready, settings, pinnedIds, removedIds, manualOrder]);
  useEffect(() => {
    if (ready && settings) saveJson<SavedProgress>(StorageKeys.progress, { key: tripKey(settings), doneIds, doneAt });
  }, [ready, settings, doneIds, doneAt]);

  const startTrip = useCallback(
    async (s: TripSettings) => {
      // Same trip (city, date, start time): keep likes, edits and ticked-off stops.
      // A different trip starts a fresh deck.
      if (settings && tripKey(settings) === tripKey(s)) {
        await load({ ...s, interests: settings.interests }, profile.swipes, true);
        return;
      }
      await load(s, []);
    },
    [load, settings, profile.swipes],
  );

  const setInterests = useCallback(
    (interests: Category[]) => {
      setSettings((prev) => (prev ? { ...prev, interests } : prev));
      setProfile((prev) => rebuildProfile(interests, prev.swipes, byId));
    },
    [byId],
  );

  const swipe = useCallback(
    (a: Attraction, decision: SwipeDecision) => setProfile((p) => applySwipe(p, a, decision)),
    [],
  );
  const undo = useCallback(
    () => setProfile((p) => (p.swipes.length ? undoLastSwipe(p, settings?.interests ?? [], byId) : p)),
    [settings, byId],
  );

  // Forecast sunset when we have one, else worked out from the date and the city's position.
  const sunsetMinutes = useMemo(() => {
    if (rain.sunsetMinutes !== undefined) return rain.sunsetMinutes;
    const d = data?.destination;
    const at = d && settings ? sunsetMinutesAt(settings.date, d.center.lat, d.center.lng, d.timeZone) : undefined;
    return at ?? DEFAULT_SUNSET_MINUTES;
  }, [rain.sunsetMinutes, data, settings]);

  const eligible = useMemo(
    () => {
      if (!settings || !data) return [];
      const status = new Map(data.neighborhoods.features.map((f) => [f.properties.id, f.properties.visitorStatus]));
      const statusOf = (a: Attraction) => (a.neighborhoodId ? status.get(a.neighborhoodId) : undefined);
      return data.attractions.filter((a) => eligibleForTrip(a, settings, statusOf, sunsetMinutes));
    },
    [settings, data, sunsetMinutes],
  );

  // The card on screen stays put when photos or texts arrive in the background and re-rank the deck.
  const shownTop = useRef<{ id: string; swipes: number } | undefined>(undefined);
  const deck = useMemo(() => {
    if (!settings) return [];
    const swiped = new Set(profile.swipes.map((s) => s.attractionId));
    const remaining = eligible.filter((a) => !swiped.has(a.id));
    const ranked = rankDeck(remaining, profile, scoreContextFrom(settings, rain.rainExpected), { swipedCount: profile.swipes.length }, byId);
    return keepTop(ranked, shownTop.current, profile.swipes.length);
  }, [settings, eligible, profile, rain, byId]);
  useEffect(() => {
    shownTop.current = deck[0] ? { id: deck[0].attraction.id, swipes: profile.swipes.length } : undefined;
  }, [deck, profile.swipes.length]);

  const neighborhoodOf = useCallback(
    (a: Attraction) => data?.neighborhoods.features.find((f) => f.properties.id === a.neighborhoodId),
    [data],
  );

  const plan = useMemo<Itinerary | undefined>(() => {
    if (!settings || !data) return undefined;
    const input = {
      settings,
      attractions: data.attractions,
      neighborhoods: data.neighborhoods.features,
      profile,
      rainExpected: rain.rainExpected,
      sunsetMinutes,
      pinnedIds,
      removedIds,
      manualOrder,
      country: data.destination.country,
    };
    const first = buildItinerary(input);
    if ((streetLegs.size || transitRides.size) && first.stops.length) {
      // Re-time the same day with real street routes and transit lines. The order is
      // frozen to the estimate-based one, so the stops don't reshuffle when they arrive;
      // anything that no longer fits with the real times goes to "Didn't fit".
      return buildItinerary({ ...input, manualOrder: manualOrder ?? first.stops.map((st) => st.attractionId), streetLegs, transitRides });
    }
    return first;
  }, [settings, data, profile, rain, sunsetMinutes, pinnedIds, removedIds, manualOrder, streetLegs, transitRides]);

  // Save the plan for offline use; "saved" is only claimed when storage accepted it.
  useEffect(() => {
    if (!plan) return;
    let alive = true;
    saveJson(StorageKeys.itinerary, plan).then((ok) => {
      if (!alive) return;
      setSaveFailed(!ok);
      if (ok) setSavedAt(new Date().toISOString());
    });
    return () => {
      alive = false;
    };
  }, [plan]);

  // Keep every planned day in Saved days, updated as you edit it.
  useEffect(() => {
    if (!ready || !settings || !data || !plan || settings.mode === 'live' || !plan.stops.length) return;
    const first = plan.stops.map((st) => byId.get(st.attractionId)).find((a) => a?.photoUrl);
    const day: SavedDay = {
      key: tripKey(settings),
      settings,
      swipes: profile.swipes,
      pinnedIds,
      removedIds,
      manualOrder,
      cityName: data.destination.name,
      stopCount: plan.stops.length,
      endsAt: plan.endsAt,
      photoUrl: first?.photoUrl,
      savedAt: new Date().toISOString(),
    };
    setSavedDays((list) => {
      if (sameSavedDay(list.find((d) => d.key === day.key), day)) return list;
      const next = upsertSavedDay(list, day);
      saveJson(StorageKeys.savedDays, next);
      return next;
    });
  }, [ready, settings, data, plan, byId, profile.swipes, pinnedIds, removedIds, manualOrder]);

  const openSavedDay = useCallback(
    async (key: string) => {
      const day = savedDays.find((d) => d.key === key);
      if (!day) return;
      await load(day.settings, day.swipes);
      setPinnedIds(day.pinnedIds);
      setRemovedIds(day.removedIds);
      setManualOrder(day.manualOrder);
    },
    [savedDays, load],
  );
  const deleteSavedDay = useCallback((key: string) => {
    setSavedDays((list) => {
      const next = list.filter((d) => d.key !== key);
      saveJson(StorageKeys.savedDays, next);
      return next;
    });
  }, []);

  const swapIn = useCallback((id: string) => {
    rememberEdits();
    setRemovedIds((r) => r.filter((x) => x !== id));
    setPinnedIds((p) => [id, ...p.filter((x) => x !== id)]);
  }, [rememberEdits]);
  const removeStop = useCallback((id: string) => {
    rememberEdits();
    setPinnedIds((p) => p.filter((x) => x !== id));
    setRemovedIds((r) => (r.includes(id) ? r : [...r, id]));
  }, [rememberEdits]);
  const restoreStop = useCallback((id: string) => {
    rememberEdits();
    setRemovedIds((r) => r.filter((x) => x !== id));
  }, [rememberEdits]);

  const moveStop = useCallback((plan: Itinerary, id: string, dir: -1 | 1) => {
    const order = plan.stops.map((st) => st.attractionId);
    const i = order.indexOf(id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= order.length) return;
    rememberEdits();
    [order[i], order[j]] = [order[j], order[i]];
    setManualOrder(order);
  }, [rememberEdits]);

  const swapOptions = useCallback(
    (plan: Itinerary, id: string) =>
      data
        ? listSwapOptions(plan, id, {
            attractions: data.attractions,
            profile,
            neighborhoods: data.neighborhoods.features,
            rainExpected: rain.rainExpected,
            sunsetMinutes,
          })
        : [],
    [data, profile, rain, sunsetMinutes],
  );
  const swapStop = useCallback(
    (plan: Itinerary, id: string, replacementId?: string) => {
      if (!data) return undefined;
      const next = replacementId ?? swapOptions(plan, id)[0]?.attractionId;
      rememberEdits();
      setRemovedIds((r) => [...r.filter((x) => x !== next), ...(r.includes(id) ? [] : [id])]);
      if (next) {
        setPinnedIds((p) => [next, ...p.filter((x) => x !== next && x !== id)]);
        // Keep the user's order: the replacement takes the removed stop's place.
        const order = (m: string[]) => m.filter((x) => x !== next).map((x) => (x === id ? next : x));
        setManualOrder((m) => order(m ?? plan.stops.map((st) => st.attractionId)));
      }
      return next ? data.attractions.find((a) => a.id === next)?.name : undefined;
    },
    [data, swapOptions, rememberEdits],
  );
  const resetOrder = useCallback(() => {
    rememberEdits();
    setManualOrder(undefined);
  }, [rememberEdits]);

  const markDone = useCallback((id: string, at: string) => setDoneAt((d) => ({ ...d, [id]: at })), []);
  const undoDone = useCallback(
    (id: string) =>
      setDoneAt((d) => {
        const { [id]: _gone, ...rest } = d;
        return rest;
      }),
    [],
  );
  const skipStops = useCallback((plan: Itinerary, ids: string[]) => {
    rememberEdits();
    const skip = new Set(ids);
    setPinnedIds((p) => p.filter((x) => !skip.has(x)));
    setRemovedIds((r) => [...r.filter((x) => !skip.has(x)), ...ids]);
    // Lock the order so the stops already visited stay first.
    setManualOrder(plan.stops.map((st) => st.attractionId).filter((x) => !skip.has(x)));
  }, [rememberEdits]);

  const value = useMemo<TripState>(() => ({
    ready,
    settings,
    data,
    profile,
    rain,
    deck,
    byId,
    neighborhoodOf,
    startTrip,
    setInterests,
    swipe,
    undo,
    sunsetMinutes,
    plan,
    pinnedIds,
    removedIds,
    swapIn,
    removeStop,
    restoreStop,
    manualOrder,
    moveStop,
    swapStop,
    swapOptions,
    resetOrder,
    undoEdit,
    streetLegs,
    addStreetLegs,
    transitRides,
    addTransitRides,
    doneIds,
    doneAt,
    markDone,
    undoDone,
    skipStops,
    savedAt,
    saveFailed,
    usingCachedData,
    cityEnriching,
    savedDays,
    openSavedDay,
    deleteSavedDay,
  }), [ready, settings, data, profile, rain, deck, byId, neighborhoodOf, startTrip, setInterests, swipe, undo, sunsetMinutes, plan, pinnedIds, removedIds, swapIn, removeStop, restoreStop, manualOrder, moveStop, swapStop, swapOptions, resetOrder, undoEdit, streetLegs, addStreetLegs, transitRides, addTransitRides, doneIds, doneAt, markDone, undoDone, skipStops, savedAt, saveFailed, usingCachedData, cityEnriching, savedDays, openSavedDay, deleteSavedDay]);
  return <TripContext.Provider value={value}>{children}</TripContext.Provider>;
}

export function useTrip(): TripState {
  const ctx = useContext(TripContext);
  if (!ctx) throw new Error('useTrip must be used inside <TripProvider>');
  return ctx;
}
