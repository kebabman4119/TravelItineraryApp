import { useCallback, useEffect, useRef, useState } from 'react';

import type { Attraction, Destination } from '../core/types';
import { destinationCatalog, loadDestinationData } from '../data/sources';
import { useSocial } from './SocialContext';
import type { Post } from './types';

/** All posts for a city (call `reload` to fetch them), with the actions on them. Changes show at once and roll back if saving fails. */
export function useCityFeed(cityId: string | undefined) {
  const { store, me, ready } = useSocial();
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const live = useRef(true);

  const reload = useCallback(async () => {
    if (!cityId || !ready) return;
    setLoading(true);
    try {
      const list = await store.listCity(cityId);
      if (live.current) {
        setPosts(list);
        setError(undefined);
      }
    } catch (e) {
      if (live.current) setError((e as Error).message);
    } finally {
      if (live.current) setLoading(false);
    }
  }, [cityId, ready, store]);

  // Screens call `reload` when they come into focus (first show included), so a new post shows on return.
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const replace = (p: Post | undefined) => p && setPosts((list) => list.map((x) => (x.id === p.id ? p : x)));

  const run = async (optimistic: (list: Post[]) => Post[], save: () => Promise<unknown>) => {
    const before = posts;
    setPosts(optimistic(before));
    try {
      await save();
    } catch (e) {
      setPosts(before);
      setError((e as Error).message);
    }
  };

  return {
    posts,
    loading,
    error,
    reload,
    clearError: () => setError(undefined),
    toggleHelpful: (p: Post) =>
      run(
        (l) =>
          l.map((x) =>
            x.id === p.id
              ? { ...x, helpfulBy: x.helpfulBy.includes(me.id) ? x.helpfulBy.filter((u) => u !== me.id) : [...x.helpfulBy, me.id] }
              : x,
          ),
        async () => replace(await store.toggleHelpful(p.cityId, p.id, me.id)),
      ),
    report: (p: Post) =>
      run(
        (l) => l.map((x) => (x.id === p.id ? { ...x, reportedBy: [...x.reportedBy, me.id] } : x)),
        () => store.report(p.cityId, p.id, me.id),
      ),
    remove: (p: Post) =>
      run(
        (l) => l.filter((x) => x.id !== p.id),
        () => store.remove(p.cityId, p.id, me.id),
      ),
  };
}

/** The city and its known places (from the travel app's city data), for picking what a post is about. */
export function useCityPlaces(cityId: string | undefined) {
  const [destination, setDestination] = useState<Destination>();
  const [places, setPlaces] = useState<Attraction[]>([]);
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (!cityId) return;
    let alive = true;
    destinationCatalog.getDestination(cityId).then((d) => alive && d && setDestination(d)).catch(() => undefined);
    loadDestinationData(cityId)
      .then((d) => {
        if (!alive) return;
        setDestination(d.destination);
        setPlaces(d.attractions);
      })
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [cityId]);
  return { destination, places, error };
}
