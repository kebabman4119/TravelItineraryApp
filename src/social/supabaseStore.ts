/**
 * The shared feed on Supabase (free tier): anonymous accounts, a Postgres `posts`
 * table and a public `post-photos` bucket. The tables, rules and limits are in
 * supabase/schema.sql. Turned on by EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import type { FeedStore, NewPost, PhotoData, Post, PostKind } from './types';

export const PHOTO_BUCKET = 'post-photos';

/** A row of `posts` with its helpful votes and the viewer's own report embedded. */
export interface PostRow {
  id: string;
  city_id: string;
  place_id: string | null;
  place_name: string;
  kind: PostKind;
  body: string;
  rating: number | null;
  photo_path: string | null;
  author_id: string;
  author_name: string;
  created_at: string;
  ends_at: string | null;
  report_count: number;
  post_helpful?: { user_id: string }[];
  post_reports?: { user_id: string }[];
}

const SELECT = '*, post_helpful(user_id), post_reports(user_id)';

/** Turn a row into a Post as this viewer sees it. Other people's reports become stand-ins that only count. */
export function rowToPost(r: PostRow, viewerId: string, photoUrl: (path: string) => string): Post {
  const mine = (r.post_reports ?? []).some((x) => x.user_id === viewerId);
  const others = Math.max(0, r.report_count - (mine ? 1 : 0));
  return {
    id: r.id,
    cityId: r.city_id,
    placeId: r.place_id ?? undefined,
    placeName: r.place_name,
    kind: r.kind,
    text: r.body,
    rating: r.rating ?? undefined,
    photoUri: r.photo_path ? photoUrl(r.photo_path) : undefined,
    author: { id: r.author_id, name: r.author_name },
    createdAt: r.created_at,
    endsAt: r.ends_at ?? undefined,
    helpfulBy: (r.post_helpful ?? []).map((h) => h.user_id),
    reportedBy: [...(mine ? [viewerId] : []), ...Array.from({ length: others }, (_, i) => `other-${i}`)],
  };
}

/** base64 to bytes, without relying on atob (missing on some phones). */
export function base64ToBytes(b64: string): Uint8Array {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = b64.replace(/^data:[^,]*,/, '').replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n =
      (chars.indexOf(clean[i]) << 18) |
      (chars.indexOf(clean[i + 1]) << 12) |
      ((i + 2 < clean.length ? chars.indexOf(clean[i + 2]) : 0) << 6) |
      (i + 3 < clean.length ? chars.indexOf(clean[i + 3]) : 0);
    out[o++] = (n >> 16) & 255;
    if (i + 2 < clean.length) out[o++] = (n >> 8) & 255;
    if (i + 3 < clean.length) out[o++] = n & 255;
  }
  return out.slice(0, o);
}

export function supabaseConfig(): { url: string; key: string } | undefined {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const key = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  return url && key ? { url, key } : undefined;
}

export function makeClient(url: string, key: string): SupabaseClient {
  return createClient(url, key, {
    auth: { storage: AsyncStorage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false },
  });
}

/** Signs in anonymously once (kept on the device) and returns the account id. */
export async function ensureUser(client: SupabaseClient): Promise<string> {
  const { data } = await client.auth.getSession();
  if (data.session?.user) return data.session.user.id;
  const res = await client.auth.signInAnonymously();
  if (res.error || !res.data.user) {
    throw new Error(`Couldn't sign in to the shared feed (${res.error?.message ?? 'no user'}). Anonymous sign-ins must be on in Supabase.`);
  }
  return res.data.user.id;
}

function friendly(e: { message: string } | null, what: string): Error {
  const m = e?.message ?? 'unknown error';
  if (/rate|too many/i.test(m)) return new Error(`You're posting a lot. Wait a little and try again.`);
  return new Error(`Couldn't ${what} (${m}).`);
}

export function createSupabaseStore(client: SupabaseClient, viewerId: string): FeedStore {
  const photoUrl = (path: string) => client.storage.from(PHOTO_BUCKET).getPublicUrl(path).data.publicUrl;
  const one = async (id: string) => {
    const { data, error } = await client.from('posts').select(SELECT).eq('id', id).maybeSingle();
    if (error) throw friendly(error, 'load the post');
    return data ? rowToPost(data as PostRow, viewerId, photoUrl) : undefined;
  };
  return {
    shared: true,
    async listCity(cityId) {
      const { data, error } = await client
        .from('posts')
        .select(SELECT)
        .eq('city_id', cityId)
        .order('created_at', { ascending: false })
        .limit(300);
      if (error) throw friendly(error, 'load the feed');
      return (data as PostRow[]).map((r) => rowToPost(r, viewerId, photoUrl));
    },
    async add(p: NewPost, photo?: PhotoData) {
      let photoPath: string | null = null;
      if (photo) {
        photoPath = `${viewerId}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.jpg`;
        const up = await client.storage
          .from(PHOTO_BUCKET)
          .upload(photoPath, base64ToBytes(photo.base64), { contentType: photo.mimeType, upsert: false });
        if (up.error) throw friendly(up.error, 'upload the photo');
      }
      const { data, error } = await client
        .from('posts')
        .insert({
          city_id: p.cityId,
          place_id: p.placeId ?? null,
          place_name: p.placeName.trim(),
          kind: p.kind,
          body: p.text.trim(),
          rating: p.kind === 'review' ? p.rating : null,
          photo_path: photoPath,
          author_name: p.author.name.trim(),
          ends_at: p.endsAt ?? null,
        })
        .select(SELECT)
        .single();
      if (error) {
        if (photoPath) await client.storage.from(PHOTO_BUCKET).remove([photoPath]);
        throw friendly(error, 'post');
      }
      return rowToPost(data as PostRow, viewerId, photoUrl);
    },
    async toggleHelpful(_cityId, postId, userId) {
      const has = await client.from('post_helpful').select('user_id').eq('post_id', postId).eq('user_id', userId).maybeSingle();
      const res = has.data
        ? await client.from('post_helpful').delete().eq('post_id', postId).eq('user_id', userId)
        : await client.from('post_helpful').insert({ post_id: postId });
      if (res.error) throw friendly(res.error, 'save that');
      return one(postId);
    },
    async report(_cityId, postId) {
      const res = await client.from('post_reports').insert({ post_id: postId });
      // 23505 = already reported by this person: fine.
      if (res.error && res.error.code !== '23505') throw friendly(res.error, 'send the report');
      return one(postId).catch(() => undefined);
    },
    async remove(_cityId, postId, userId) {
      const { data, error } = await client.from('posts').delete().eq('id', postId).eq('author_id', userId).select('photo_path');
      if (error) throw friendly(error, 'delete the post');
      const paths = (data ?? []).map((r: { photo_path: string | null }) => r.photo_path).filter((x): x is string => !!x);
      if (paths.length) await client.storage.from(PHOTO_BUCKET).remove(paths);
      return (data ?? []).length > 0;
    },
  };
}
