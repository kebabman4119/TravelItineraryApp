/**
 * Fetches street walking routes for the plan's walking legs (and road routes for
 * taxi legs) in the background
 * (3 at a time), then hands them to the trip state, which re-times the day.
 * Fails soft: if the routing server can't be reached, the plan keeps its
 * straight-line estimates and says so.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import { legsNeedingStreetRoutes, type StreetLeg } from '../core/streetRoutes';
import type { Itinerary, RouteLeg } from '../core/types';
import { config } from '../services/config';
import { fetchStreetRoute } from '../services/streetRoutes';

export type StreetRouteStatus =
  | { state: 'off' }
  | { state: 'idle' }
  | { state: 'loading'; done: number; total: number }
  | { state: 'partial'; failed: number; reason: string }
  | { state: 'unavailable'; reason: string };

const CONCURRENCY = 2;

export function useStreetRoutes(
  plan: Itinerary | undefined,
  have: ReadonlyMap<string, StreetLeg>,
  add: (entries: [string, StreetLeg][]) => void,
): { status: StreetRouteStatus; retry: () => void } {
  const [status, setStatus] = useState<StreetRouteStatus>({ state: config.streetRouting ? 'idle' : 'off' });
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
  const needs = config.streetRouting ? legsNeedingStreetRoutes(legs, have) : [];
  const needsSig = needs.map((n) => n.key).join('|');
  // The latest list of walks still missing a street route, for the follow-up pass below.
  const needsRef = useRef(needs);
  needsRef.current = needs;
  const passes = useRef(0);

  useEffect(() => {
    if (!config.streetRouting) return;
    const todo = needs.filter((n) => !inflight.current.has(n.key) && !failed.current.has(n.key));
    if (!todo.length) {
      const reasons = [...failed.current.values()];
      if (needs.length && reasons.length && needs.every((n) => failed.current.has(n.key))) {
        setStatus({ state: 'unavailable', reason: reasons[0] });
      } else if (needs.length && reasons.length) {
        setStatus({ state: 'partial', failed: needs.filter((n) => failed.current.has(n.key)).length, reason: reasons[0] });
      } else if (!inflight.current.size) setStatus({ state: 'idle' });
      return;
    }
    const total = todo.length;
    let done = 0;
    let batch: [string, StreetLeg][] = [];
    const flush = () => {
      if (batch.length) add(batch);
      batch = [];
    };
    setStatus({ state: 'loading', done: 0, total });
    todo.forEach((n) => inflight.current.add(n.key));

    const queue = [...todo];
    const worker = async () => {
      for (let n = queue.shift(); n; n = queue.shift()) {
        try {
          batch.push([n.key, await fetchStreetRoute(n.points, n.profile === 'car' ? config.osrmCarBaseUrl : config.osrmBaseUrl)]);
        } catch (e) {
          failed.current.set(n.key, (e as Error).message);
        } finally {
          inflight.current.delete(n.key);
          done++;
          if (mounted.current) setStatus({ state: 'loading', done, total });
          if (batch.length >= 4) flush();
        }
      }
    };
    Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker)).then(() => {
      // Results are kept even if the screen moved on: they're cached for next time.
      flush();
      // The plan re-times itself as routes arrive and can ask for a walk that wasn't in this batch
      // (a different stop order, say). Take one more pass for anything still missing and not failed.
      setTimeout(() => {
        if (!mounted.current || passes.current >= 3) return;
        const left = needsRef.current.filter((n) => !failed.current.has(n.key) && !inflight.current.has(n.key));
        if (left.length) {
          passes.current++;
          setRetryTick((t) => t + 1);
        }
      }, 400);
      if (!mounted.current || inflight.current.size) return;
      const bad = todo.filter((n) => failed.current.has(n.key));
      setStatus(
        bad.length === total
          ? { state: 'unavailable', reason: failed.current.get(bad[0].key)! }
          : bad.length
            ? { state: 'partial', failed: bad.length, reason: failed.current.get(bad[0].key)! }
            : { state: 'idle' },
      );
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsSig, retryTick]);

  const retry = useCallback(() => {
    failed.current.clear();
    passes.current = 0;
    setRetryTick((t) => t + 1);
  }, []);
  return { status, retry };
}
