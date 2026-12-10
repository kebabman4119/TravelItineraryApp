/**
 * The clock for live mode: the destination's local time, refreshed every 30 s.
 * "Simulate" lets you try live mode before the trip day: it starts the clock at
 * the trip's start time on the trip date and moves it in steps.
 */
import { useCallback, useEffect, useState } from 'react';

import { fromMinutes, nowInZone, toMinutes } from '../core/time';

export interface LiveClock {
  now: { date: string; time: string };
  simulated: boolean;
  simulate: (date: string, time: string) => void;
  advance: (minutes: number) => void;
  useRealTime: () => void;
}

export function useLiveClock(timeZone: string | undefined): LiveClock {
  const [real, setReal] = useState(() => nowInZone(timeZone ?? 'UTC'));
  const [sim, setSim] = useState<{ date: string; time: string }>();

  useEffect(() => {
    setReal(nowInZone(timeZone ?? 'UTC'));
    const t = setInterval(() => setReal(nowInZone(timeZone ?? 'UTC')), 30_000);
    return () => clearInterval(t);
  }, [timeZone]);

  const simulate = useCallback((date: string, time: string) => setSim({ date, time }), []);
  const advance = useCallback(
    (m: number) => setSim((s) => (s ? { ...s, time: fromMinutes(Math.min(toMinutes(s.time) + m, 1439)) } : s)),
    [],
  );
  const useRealTime = useCallback(() => setSim(undefined), []);

  return { now: sim ?? real, simulated: !!sim, simulate, advance, useRealTime };
}
