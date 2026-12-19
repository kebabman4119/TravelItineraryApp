/**
 * Looks up real transit lines for the plan's transit legs in the background
 * (one at a time, to go easy on the free Overpass servers), then hands them to
 * the trip state, which re-times the day. Fails soft: legs keep their
 * transit/taxi estimate.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import { legsNeedingRides } from '../core/transitRides';
import type { Itinerary, RouteLeg, TransitRide } from '../core/types';
import { config } from '../services/config';
import { fetchTransitRide } from '../services/transitRides';

export type TransitRideStatus =
  | { state: 'off' }
  | { state: 'idle' }
  | { state: 'loading'; done: number; total: number }
  | { state: 'unavailable'; reason: string };

export function useTransitRides(
  plan: Itinerary | undefined,
  have: ReadonlyMap<string, TransitRide | null>,
  add: (entries: [string, TransitRide | null][]) => void,
): { status: TransitRideStatus; retry: () => void } {
  const [status, setStatus] = useState<TransitRideStatus>({ state: config.transitRides ? 'idle' : 'off' });
  const inflight = useRef(new Set<string>());
  const failed = useRef(new Map<string, string>());
  const [retryTick, setRetryTick] = useState(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const legs: RouteLeg[] = plan ? [...plan.stops.map((s) => s.legIn), ...(plan.returnLeg ? [plan.returnLeg] : [])] : [];
  const needs = config.transitRides ? legsNeedingRides(legs, have) : [];
  const needsSig = needs.map((n) => n.key).join('|');

  useEffect(() => {
    if (!config.transitRides) return;
    const todo = needs.filter((n) => !inflight.current.has(n.key) && !failed.current.has(n.key));
    if (!todo.length) {
      const reasons = [...failed.current.values()];
      if (needs.length && reasons.length) setStatus({ state: 'unavailable', reason: reasons[0] });
      else if (!inflight.current.size) setStatus({ state: 'idle' });
      return;
    }
    const total = todo.length;
    todo.forEach((n) => inflight.current.add(n.key));
    setStatus({ state: 'loading', done: 0, total });
    (async () => {
      let done = 0;
      for (const n of todo) {
        try {
          const ride = await fetchTransitRide(n.from, n.to);
          // Each answer re-times the day right away; results are kept even if the screen moved on.
          add([[n.key, ride]]);
        } catch (e) {
          failed.current.set(n.key, (e as Error).message);
        } finally {
          inflight.current.delete(n.key);
          done++;
          if (mounted.current) setStatus({ state: 'loading', done, total });
        }
      }
      if (!mounted.current || inflight.current.size) return;
      const bad = todo.filter((n) => failed.current.has(n.key));
      setStatus(bad.length ? { state: 'unavailable', reason: failed.current.get(bad[0].key)! } : { state: 'idle' });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsSig, retryTick]);

  const retry = useCallback(() => {
    failed.current.clear();
    setRetryTick((t) => t + 1);
  }, []);
  return { status, retry };
}
