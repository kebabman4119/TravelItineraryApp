import { useEffect, useState, useSyncExternalStore } from 'react';

import type { Attraction } from '../core/types';
import { samePhoto, type PhotoHit } from '../core/photos';
import type { GoogleDetails, GooglePhoto } from '../core/googlePlaces';
import { freeGallery } from '../data/sources/gallery';
import {
  getGoogleState, googleDetails, googleEnabled, googleGallery, googleShot, loadGoogleState, subscribeGoogle, type GoogleShot,
} from '../services/googlePlaces';

/**
 * Google's rating, review highlights and description for the card on screen
 * (one metered Place Details call), when Google is on and "Ratings, reviews and
 * descriptions" isn't switched off. Session memory only.
 */
export function useGoogleDetails(a: Pick<Attraction, 'id' | 'name' | 'location'>, cityName: string | undefined): GoogleDetails | undefined {
  const snap = useSyncExternalStore(subscribeGoogle, getGoogleState);
  const [details, setDetails] = useState<GoogleDetails | null>();
  const wanted = !!cityName && googleEnabled() && snap.settings.descriptions !== false;

  useEffect(() => {
    void loadGoogleState();
  }, []);

  useEffect(() => {
    let alive = true;
    setDetails(undefined);
    if (wanted) googleDetails(a, cityName!).then((d) => alive && setDetails(d));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a.id, wanted, cityName]);

  return details ?? undefined;
}

/** One photo in a card's gallery: a free one ready to show, or a Google one fetched when it's shown. */
export type Slide = { kind: 'free'; photo: PhotoHit; nearby?: boolean } | { kind: 'google'; photo: GooglePhoto };

/**
 * Pure: the order of a card's photos. Views of the place itself first (its own
 * photo, then Commons featured and quality pictures), then Google Maps photos,
 * then a photo only taken near the place. With "Prefer Google photos", Google's
 * come first. No picture twice.
 */
export function orderSlides(
  main: { url?: string; page?: string; credit?: string; nearby?: boolean },
  free: PhotoHit[],
  google: GooglePhoto[],
  preferGoogle: boolean,
  max = 8,
): Slide[] {
  const own: Slide[] = [];
  const seen: string[] = [];
  const addFree = (p: PhotoHit, nearby?: boolean) => {
    if (seen.some((u) => samePhoto(u, p.url))) return;
    seen.push(p.url);
    own.push({ kind: 'free', photo: p, nearby });
  };
  const mainHit = main.url ? { url: main.url, page: main.page ?? '', credit: main.credit ?? '' } : undefined;
  if (mainHit && !main.nearby) addFree(mainHit);
  free.forEach((p) => addFree(p));
  const g: Slide[] = google.map((photo) => ({ kind: 'google', photo }));
  const nearby: Slide[] = [];
  if (mainHit && main.nearby && !seen.some((u) => samePhoto(u, mainHit.url))) nearby.push({ kind: 'free', photo: mainHit, nearby: true });
  const placeFirst = own.length > 0 && !preferGoogle;
  return (placeFirst ? [...own, ...g, ...nearby] : [...g, ...own, ...nearby]).slice(0, max);
}

/**
 * The photos a card can page through. Free photos load right away (saved on the
 * device); Google's only list names from the search already made, and each image
 * is fetched (and metered) only when that photo is shown — see useGoogleShot.
 */
export function usePhotoGallery(
  a: Pick<Attraction, 'id' | 'name' | 'location' | 'photoUrl' | 'photoPage' | 'photoCredit' | 'photoKind' | 'commonsCategory' | 'wikidata'>,
  cityName: string | undefined,
): Slide[] {
  const snap = useSyncExternalStore(subscribeGoogle, getGoogleState);
  const [free, setFree] = useState<PhotoHit[]>([]);
  const [google, setGoogle] = useState<GooglePhoto[]>([]);
  const googleOn = !!cityName && googleEnabled();

  useEffect(() => {
    let alive = true;
    setFree([]);
    if (a.commonsCategory || a.wikidata) freeGallery(a).then((p) => alive && setFree(p));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a.id]);

  useEffect(() => {
    let alive = true;
    setGoogle([]);
    if (googleOn) googleGallery(a, cityName!).then((p) => alive && setGoogle(p));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a.id, googleOn, cityName]);

  return orderSlides({ url: a.photoUrl, page: a.photoPage, credit: a.photoCredit, nearby: a.photoKind === 'nearby' }, free, google, !!snap.settings.preferGoogle);
}

/** The image for a Google slide, fetched only while it's on screen. */
export function useGoogleShot(photo: GooglePhoto | undefined): GoogleShot | null | undefined {
  const [shot, setShot] = useState<GoogleShot | null>();
  useEffect(() => {
    let alive = true;
    setShot(undefined);
    if (photo) googleShot(photo).then((s) => alive && setShot(s));
    return () => {
      alive = false;
    };
  }, [photo]);
  return shot;
}
