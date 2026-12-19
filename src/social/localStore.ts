/** Posts kept on this device only (AsyncStorage). Used until a shared backend is set up, and in tests. */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { newId } from './feed';
import type { FeedStore, NewPost, Post } from './types';

const key = (cityId: string) => `wayside-local:v1:posts:${cityId}`;

async function read(cityId: string): Promise<Post[]> {
  try {
    const raw = await AsyncStorage.getItem(key(cityId));
    return raw ? (JSON.parse(raw) as Post[]) : [];
  } catch {
    return [];
  }
}

async function write(cityId: string, posts: Post[]): Promise<void> {
  await AsyncStorage.setItem(key(cityId), JSON.stringify(posts));
}

export function createLocalStore(now: () => Date = () => new Date()): FeedStore {
  const update = async (cityId: string, postId: string, fn: (p: Post) => Post) => {
    const posts = await read(cityId);
    const i = posts.findIndex((p) => p.id === postId);
    if (i < 0) return undefined;
    posts[i] = fn(posts[i]);
    await write(cityId, posts);
    return posts[i];
  };
  return {
    shared: false,
    listCity: read,
    async add(input: NewPost) {
      const at = now();
      const post: Post = { ...input, id: newId(at), createdAt: at.toISOString(), helpfulBy: [], reportedBy: [] };
      const posts = await read(input.cityId);
      try {
        await write(input.cityId, [post, ...posts]);
      } catch {
        throw new Error('This device is out of space for posts. Delete an old post or use a smaller photo.');
      }
      return post;
    },
    toggleHelpful: (cityId, postId, userId) =>
      update(cityId, postId, (p) => ({
        ...p,
        helpfulBy: p.helpfulBy.includes(userId) ? p.helpfulBy.filter((u) => u !== userId) : [...p.helpfulBy, userId],
      })),
    report: (cityId, postId, userId) =>
      update(cityId, postId, (p) => (p.reportedBy.includes(userId) ? p : { ...p, reportedBy: [...p.reportedBy, userId] })),
    async remove(cityId, postId, userId) {
      const posts = await read(cityId);
      const next = posts.filter((p) => !(p.id === postId && p.author.id === userId));
      if (next.length === posts.length) return false;
      await write(cityId, next);
      return true;
    },
  };
}
