import { useEffect, useState, useSyncExternalStore } from 'react';

import type { Attraction } from '../core/types';
import { hasRealDescription } from '../core/describe';
import { getGoogleState, googleEnabled, googlePhoto, googleSummary, loadGoogleState, subscribeGoogle, type GoogleShot, type GoogleSummary } from '../services/googlePlaces';

/** A Google photo for this place when Google is switched on (by key) and allowed (by the usage cap); otherwise undefined. */
export function useGooglePhoto(a: Pick<Attraction, 'id' | 'name' | 'location' | 'photoUrl'>, cityName: string | undefined): GoogleShot | undefined {
  const snap = useSyncExternalStore(subscribeGoogle, getGoogleState);
  const [shot, setShot] = useState<GoogleShot | null>();
  const wanted = !!cityName && googleEnabled() && (snap.settings.preferGoogle || !a.photoUrl);

  useEffect(() => {
    void loadGoogleState();
  }, []);

  useEffect(() => {
    let alive = true;
    setShot(undefined);
    if (wanted) googlePhoto(a, cityName!).then((s) => alive && setShot(s));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a.id, wanted, cityName]);

  return shot ?? undefined;
}

/**
 * Google's editorial summary for a card that only has a line built from map
 * details, when Google is on and descriptions aren't switched off. Loads only for
 * the card being shown, so the deck stays fast and the allowance lasts.
 */
export function useGoogleSummary(a: Pick<Attraction, 'id' | 'name' | 'location' | 'description' | 'descriptionSource'>, cityName: string | undefined): GoogleSummary | undefined {
  const snap = useSyncExternalStore(subscribeGoogle, getGoogleState);
  const [summary, setSummary] = useState<GoogleSummary | null>();
  const wanted = !!cityName && googleEnabled() && snap.settings.descriptions !== false && !hasRealDescription(a);

  useEffect(() => {
    let alive = true;
    setSummary(undefined);
    if (wanted) googleSummary(a, cityName!).then((s) => alive && setSummary(s));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a.id, wanted, cityName]);

  return summary ?? undefined;
}
