/**
 * The clock for live mode: the destination's local time, refreshed every 30 s.
 */
import { useEffect, useState } from 'react';

import { nowInZone } from '../core/time';

export interface LiveClock {
  now: { date: string; time: string };
}

export function useLiveClock(timeZone: string | undefined): LiveClock {
  const [now, setNow] = useState(() => nowInZone(timeZone ?? 'UTC'));

  useEffect(() => {
    setNow(nowInZone(timeZone ?? 'UTC'));
    const t = setInterval(() => setNow(nowInZone(timeZone ?? 'UTC')), 30_000);
    return () => clearInterval(t);
  }, [timeZone]);

  return { now };
}
