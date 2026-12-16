import { useEffect, useState, useSyncExternalStore } from 'react';

import type { Attraction } from '../core/types';
import { getGoogleState, googleEnabled, googlePhoto, loadGoogleState, subscribeGoogle, type GoogleShot } from '../services/googlePlaces';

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
