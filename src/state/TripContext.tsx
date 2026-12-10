/**
 * App-wide trip state: settings from setup, the loaded destination data, the
 * preference profile and the rain flag. Persists settings and swipes locally.
 * All decision logic lives in src/core; this file only wires it to React.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { rankDeck, type RankedCard } from '../core/deck';
import { buildItinerary, DEFAULT_SUNSET_MINUTES, nextBestReplacement } from '../core/scheduler';
import {
  applySwipe,
  createProfile,
  eligibleForTrip,
  rebuildProfile,
  scoreContextFrom,
  undoLastSwipe,
} from '../core/scoring';
import type { Attraction, Category, Itinerary, NeighborhoodFeature, PreferenceProfile, SwipeDecision, TripSettings } from '../core/types';
import { loadDestinationData, type DestinationData } from '../data/sources';
import { loadJson, saveJson, StorageKeys } from '../services/storage';
import { fetchRainForecast, type RainForecast } from '../services/weather';

interface TripState {
  ready: boolean;
  settings?: TripSettings;
  data?: DestinationData;
  profile: PreferenceProfile;
  rain: RainForecast;
  /** Attractions open and reachable during the trip, before ranking. */
  eligible: Attraction[];
  /** Remaining cards, best first, re-ranked after every swipe. */
  deck: RankedCard[];
  byId: Map<string, Attraction>;
  neighborhoodOf: (a: Attraction) => NeighborhoodFeature | undefined;
  startTrip: (settings: TripSettings) => Promise<void>;
  setInterests: (interests: Category[]) => void;
  swipe: (attraction: Attraction, decision: SwipeDecision) => void;
  undo: () => void;
  resetSwipes: () => void;
  /** Sunset from Open-Meteo, or the 19:00 fallback. */
  sunsetMinutes: number;
  /** Built on demand from the current likes and edits. */
  buildPlan: () => Itinerary | undefined;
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
  swapStop: (plan: Itinerary, attractionId: string) => string | undefined;
  resetOrder: () => void;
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
  const loadSeq = useRef(0);

  const byId = useMemo(() => new Map((data?.attractions ?? []).map((a) => [a.id, a])), [data]);

  const load = useCallback(async (s: TripSettings, swipes: PreferenceProfile['swipes'] = []) => {
    const seq = ++loadSeq.current;
    const d = await loadDestinationData(s.destinationId);
    if (seq !== loadSeq.current) return;
    const map = new Map(d.attractions.map((a) => [a.id, a]));
    setSettings(s);
    setData(d);
    setProfile(rebuildProfile(s.interests, swipes, map));
    setRain({ rainExpected: false });
    setPinnedIds([]);
    setRemovedIds([]);
    setManualOrder(undefined);
    fetchRainForecast(d.destination, s).then((r) => {
      if (seq === loadSeq.current) setRain(r);
    });
  }, []);

  // Restore the last trip on launch.
  useEffect(() => {
    (async () => {
      const s = await loadJson<TripSettings>(StorageKeys.trip);
      const p = await loadJson<PreferenceProfile>(StorageKeys.profile);
      if (s) {
        try {
          await load(s, p?.swipes ?? []);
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

  const startTrip = useCallback(
    async (s: TripSettings) => {
      // A new trip (new city or times) starts a fresh deck.
      await load(s, []);
    },
    [load],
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
  const resetSwipes = useCallback(() => setProfile(createProfile(settings?.interests ?? [])), [settings]);

  const eligible = useMemo(
    () => {
      if (!settings || !data) return [];
      const status = new Map(data.neighborhoods.features.map((f) => [f.properties.id, f.properties.visitorStatus]));
      const statusOf = (a: Attraction) => (a.neighborhoodId ? status.get(a.neighborhoodId) : undefined);
      return data.attractions.filter((a) => eligibleForTrip(a, settings, statusOf, rain.sunsetMinutes ?? DEFAULT_SUNSET_MINUTES));
    },
    [settings, data, rain],
  );

  const deck = useMemo(() => {
    if (!settings) return [];
    const swiped = new Set(profile.swipes.map((s) => s.attractionId));
    const remaining = eligible.filter((a) => !swiped.has(a.id));
    return rankDeck(remaining, profile, scoreContextFrom(settings, rain.rainExpected), { swipedCount: profile.swipes.length }, byId);
  }, [settings, eligible, profile, rain, byId]);

  const neighborhoodOf = useCallback(
    (a: Attraction) => data?.neighborhoods.features.find((f) => f.properties.id === a.neighborhoodId),
    [data],
  );

  const sunsetMinutes = rain.sunsetMinutes ?? DEFAULT_SUNSET_MINUTES;
  const buildPlan = useCallback(() => {
    if (!settings || !data) return undefined;
    const plan = buildItinerary({
      settings,
      attractions: data.attractions,
      neighborhoods: data.neighborhoods.features,
      profile,
      rainExpected: rain.rainExpected,
      sunsetMinutes,
      pinnedIds,
      removedIds,
      manualOrder,
    });
    saveJson(StorageKeys.itinerary, plan);
    return plan;
  }, [settings, data, profile, rain, sunsetMinutes, pinnedIds, removedIds, manualOrder]);

  const swapIn = useCallback((id: string) => {
    setRemovedIds((r) => r.filter((x) => x !== id));
    setPinnedIds((p) => [id, ...p.filter((x) => x !== id)]);
  }, []);
  const removeStop = useCallback((id: string) => {
    setPinnedIds((p) => p.filter((x) => x !== id));
    setRemovedIds((r) => (r.includes(id) ? r : [...r, id]));
  }, []);
  const restoreStop = useCallback((id: string) => setRemovedIds((r) => r.filter((x) => x !== id)), []);

  const moveStop = useCallback((plan: Itinerary, id: string, dir: -1 | 1) => {
    const order = plan.stops.map((st) => st.attractionId);
    const i = order.indexOf(id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    setManualOrder(order);
  }, []);

  const swapStop = useCallback(
    (plan: Itinerary, id: string) => {
      if (!data) return undefined;
      const next = nextBestReplacement(plan, id, {
        attractions: data.attractions,
        profile,
        neighborhoods: data.neighborhoods.features,
        rainExpected: rain.rainExpected,
        sunsetMinutes,
      });
      setRemovedIds((r) => [...r.filter((x) => x !== next), ...(r.includes(id) ? [] : [id])]);
      if (next) {
        setPinnedIds((p) => [next, ...p.filter((x) => x !== next && x !== id)]);
        // Keep the user's order: the replacement takes the removed stop's place.
        setManualOrder((m) => (m ? m.map((x) => (x === id ? next : x)) : plan.stops.map((st) => (st.attractionId === id ? next : st.attractionId))));
      }
      return next ? data.attractions.find((a) => a.id === next)?.name : undefined;
    },
    [data, profile, rain, sunsetMinutes],
  );
  const resetOrder = useCallback(() => setManualOrder(undefined), []);

  const value: TripState = {
    ready,
    settings,
    data,
    profile,
    rain,
    eligible,
    deck,
    byId,
    neighborhoodOf,
    startTrip,
    setInterests,
    swipe,
    undo,
    resetSwipes,
    sunsetMinutes,
    buildPlan,
    pinnedIds,
    removedIds,
    swapIn,
    removeStop,
    restoreStop,
    manualOrder,
    moveStop,
    swapStop,
    resetOrder,
  };
  return <TripContext.Provider value={value}>{children}</TripContext.Provider>;
}

export function useTrip(): TripState {
  const ctx = useContext(TripContext);
  if (!ctx) throw new Error('useTrip must be used inside <TripProvider>');
  return ctx;
}
