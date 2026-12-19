/**
 * Who you are in the feed and where posts are kept. With Supabase set up
 * (EXPO_PUBLIC_SUPABASE_URL + EXPO_PUBLIC_SUPABASE_ANON_KEY) posts are shared
 * between everyone; otherwise they stay on this device.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { LIMITS, newId } from './feed';
import { createLocalStore } from './localStore';
import { createSupabaseStore, ensureUser, makeClient, supabaseConfig } from './supabaseStore';
import type { Author, FeedStore } from './types';

const PROFILE_KEY = 'wayside-local:v1:profile';

interface SocialState {
  ready: boolean;
  /** Couldn't reach the shared feed; the app fell back to this device. */
  error?: string;
  me: Author;
  store: FeedStore;
  setName: (name: string) => Promise<void>;
}

const Ctx = createContext<SocialState | undefined>(undefined);

export function SocialProvider({ children, store: injected }: { children: ReactNode; store?: FeedStore }) {
  const [me, setMe] = useState<Author>({ id: '', name: '' });
  const [store, setStore] = useState<FeedStore>(() => injected ?? createLocalStore());
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let alive = true;
    (async () => {
      let saved: Partial<Author> = {};
      try {
        saved = JSON.parse((await AsyncStorage.getItem(PROFILE_KEY)) ?? '{}');
      } catch {
        saved = {};
      }
      let id = saved.id || newId();
      const cfg = injected ? undefined : supabaseConfig();
      if (cfg) {
        try {
          const client = makeClient(cfg.url, cfg.key);
          id = await ensureUser(client);
          if (alive) setStore(createSupabaseStore(client, id));
        } catch (e) {
          if (alive) setError((e as Error).message);
        }
      }
      const profile = { id, name: saved.name ?? '' };
      await AsyncStorage.setItem(PROFILE_KEY, JSON.stringify(profile)).catch(() => undefined);
      if (alive) {
        setMe(profile);
        setReady(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [injected]);

  const setName = useCallback(
    async (name: string) => {
      const next = { ...me, name: name.trim().slice(0, LIMITS.authorName) };
      setMe(next);
      await AsyncStorage.setItem(PROFILE_KEY, JSON.stringify(next)).catch(() => undefined);
    },
    [me],
  );

  const value = useMemo(() => ({ ready, error, me, store, setName }), [ready, error, me, store, setName]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSocial(): SocialState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSocial needs SocialProvider');
  return v;
}
