import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  arrangeFeed,
  checkPost,
  endsAtFrom,
  endsLabel,
  isHidden,
  LIMITS,
  matchesPlace,
  placeKey,
  summarizePlaces,
  timeAgo,
} from '../src/social/feed';
import { createLocalStore } from '../src/social/localStore';
import { base64ToBytes, rowToPost, type PostRow } from '../src/social/supabaseStore';
import type { NewPost, Post } from '../src/social/types';

const NOW = new Date('2027-03-02T12:00:00Z');
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString();

let n = 0;
function post(over: Partial<Post> = {}): Post {
  n += 1;
  return {
    id: `p${n}`,
    cityId: 'lisbon',
    placeId: 'lisbon:belem-tower',
    placeName: 'Belém Tower',
    kind: 'review',
    text: 'Lovely in the morning, go early.',
    rating: 4,
    author: { id: 'amy', name: 'Amy' },
    createdAt: ago(30),
    helpfulBy: [],
    reportedBy: [],
    ...over,
  };
}

describe('checkPost', () => {
  const base: NewPost = { cityId: 'lisbon', placeName: 'Belém Tower', kind: 'review', text: 'Worth the queue, honestly.', rating: 5, author: { id: 'a', name: 'Amy' } };
  it('accepts a good review', () => expect(checkPost(base)).toEqual([]));
  it('needs stars and words on a review', () => {
    expect(checkPost({ ...base, rating: undefined })).toContain('Give it 1 to 5 stars.');
    expect(checkPost({ ...base, text: 'ok' })).toContain('Write a few words about it.');
  });
  it('needs a photo on a snapshot, and keeps it short', () => {
    expect(checkPost({ ...base, kind: 'snap', rating: undefined })).toContain('Add a photo.');
    expect(checkPost({ ...base, kind: 'snap', photoUri: 'x', text: 'a'.repeat(LIMITS.shortText + 1) })[0]).toMatch(/under 280/);
    expect(checkPost({ ...base, kind: 'snap', photoUri: 'x', text: '' })).toEqual([]);
  });
  it('needs words and an end time on a happening post', () => {
    expect(checkPost({ ...base, kind: 'happening', text: '' })).toEqual(["Say what's going on.", 'Pick how long it lasts.']);
    expect(checkPost({ ...base, kind: 'happening', endsAt: endsAtFrom(NOW, 3) })).toEqual([]);
  });
  it('needs a place and a name', () => {
    expect(checkPost({ ...base, placeName: ' ' })).toContain('Say which place this is about.');
    expect(checkPost({ ...base, author: { id: 'a', name: '' } })).toContain('Add a display name first.');
  });
});

describe('arrangeFeed', () => {
  it('latest = newest first', () => {
    const a = post({ createdAt: ago(60) });
    const b = post({ createdAt: ago(5) });
    expect(arrangeFeed([a, b], 'latest', 'me', NOW).map((p) => p.id)).toEqual([b.id, a.id]);
  });
  it('top = helpful votes, but age counts', () => {
    const old = post({ createdAt: ago(60 * 24 * 60), helpfulBy: ['x', 'y', 'z'] });
    const liked = post({ createdAt: ago(120), helpfulBy: ['x', 'y'] });
    const fresh = post({ createdAt: ago(1) });
    expect(arrangeFeed([fresh, old, liked], 'top', 'me', NOW).map((p) => p.id)).toEqual([liked.id, fresh.id, old.id]);
  });
  it('now = live happenings first, then snapshots from the last 6 hours; ended and old ones drop out', () => {
    const live = post({ kind: 'happening', createdAt: ago(50), endsAt: endsAtFrom(NOW, 1) });
    const ended = post({ kind: 'happening', createdAt: ago(300), endsAt: ago(60) });
    const snap = post({ kind: 'snap', createdAt: ago(10) });
    const oldSnap = post({ kind: 'snap', createdAt: ago(7 * 60) });
    const review = post({ createdAt: ago(1) });
    expect(arrangeFeed([review, oldSnap, snap, ended, live], 'now', 'me', NOW).map((p) => p.id)).toEqual([live.id, snap.id]);
  });
  it('hides posts I reported, and posts several people reported, but never my own', () => {
    const mineReported = post({ author: { id: 'me', name: 'Me' }, reportedBy: ['a', 'b', 'c'] });
    const iReported = post({ reportedBy: ['me'] });
    const many = post({ reportedBy: ['a', 'b', 'c'] });
    const two = post({ reportedBy: ['a', 'b'] });
    expect(isHidden(mineReported, 'me')).toBe(false);
    expect(arrangeFeed([mineReported, iReported, many, two], 'latest', 'me', NOW).map((p) => p.id).sort()).toEqual([mineReported.id, two.id].sort());
  });
  it('filters to one place', () => {
    const a = post();
    const b = post({ placeId: 'lisbon:other', placeName: 'Other' });
    expect(arrangeFeed([a, b], 'latest', 'me', NOW, 'lisbon:other').map((p) => p.id)).toEqual([b.id]);
  });
});

describe('place summaries', () => {
  it('averages stars, counts live posts, groups unlisted spots by name', () => {
    const list = [
      post({ rating: 5 }),
      post({ rating: 4, photoUri: 'photo-1' }),
      post({ kind: 'happening', rating: undefined, endsAt: endsAtFrom(NOW, 1) }),
      post({ placeId: undefined, placeName: 'Tiny bar ', kind: 'snap', rating: undefined }),
      post({ placeId: undefined, placeName: 'tiny bar', kind: 'snap', rating: undefined }),
    ];
    const s = summarizePlaces(list, 'me', NOW);
    expect(s[0]).toMatchObject({ placeId: 'lisbon:belem-tower', posts: 3, reviews: 2, rating: 4.5, live: 1, photoUri: 'photo-1' });
    expect(s[1]).toMatchObject({ placeId: 'name:tiny bar', posts: 2 });
    expect(placeKey(list[3])).toBe('name:tiny bar');
    expect(matchesPlace(list[4], 'name:tiny bar')).toBe(true);
    expect(matchesPlace(list[0], 'name:tiny bar')).toBe(false);
  });
});

it('formats times', () => {
  expect(timeAgo(ago(0.2), NOW)).toBe('just now');
  expect(timeAgo(ago(5), NOW)).toBe('5 min ago');
  expect(timeAgo(ago(180), NOW)).toBe('3 h ago');
  expect(timeAgo(ago(60 * 48), NOW)).toBe('2 d ago');
  expect(endsLabel(endsAtFrom(NOW, 0.5), NOW)).toBe('Ends in 30 min');
  expect(endsLabel(endsAtFrom(NOW, 3), NOW)).toBe('Ends in 3 h');
  expect(endsLabel(ago(120), NOW)).toBe('Ended 2 h ago');
});

describe('on-device store', () => {
  beforeEach(() => AsyncStorage.clear());
  it('adds, votes, reports and deletes', async () => {
    const store = createLocalStore(() => NOW);
    const p = await store.add({ cityId: 'lisbon', placeName: 'Belém Tower', kind: 'review', text: 'Go early in the day.', rating: 4, author: { id: 'amy', name: 'Amy' } });
    expect(p).toMatchObject({ createdAt: NOW.toISOString(), helpfulBy: [], reportedBy: [] });
    expect((await store.toggleHelpful('lisbon', p.id, 'bo'))?.helpfulBy).toEqual(['bo']);
    expect((await store.toggleHelpful('lisbon', p.id, 'bo'))?.helpfulBy).toEqual([]);
    expect((await store.report('lisbon', p.id, 'bo'))?.reportedBy).toEqual(['bo']);
    expect((await store.report('lisbon', p.id, 'bo'))?.reportedBy).toEqual(['bo']);
    expect(await store.remove('lisbon', p.id, 'bo')).toBe(false); // not theirs
    expect(await store.remove('lisbon', p.id, 'amy')).toBe(true);
    expect(await store.listCity('lisbon')).toEqual([]);
    expect(await store.listCity('porto')).toEqual([]);
  });
});

describe('shared (Supabase) store helpers', () => {
  const row: PostRow = {
    id: 'u1',
    city_id: 'lisbon',
    place_id: null,
    place_name: 'Tiny bar',
    kind: 'snap',
    body: 'Great fado tonight',
    rating: null,
    photo_path: 'amy/x.jpg',
    author_id: 'amy',
    author_name: 'Amy',
    created_at: ago(5),
    ends_at: null,
    report_count: 2,
    post_helpful: [{ user_id: 'bo' }],
    post_reports: [{ user_id: 'me' }],
  };
  it('maps a row, keeping other reporters anonymous', () => {
    const p = rowToPost(row, 'me', (path) => `https://cdn/${path}`);
    expect(p).toMatchObject({ placeId: undefined, text: 'Great fado tonight', photoUri: 'https://cdn/amy/x.jpg', helpfulBy: ['bo'], rating: undefined });
    expect(p.reportedBy).toEqual(['me', 'other-0']);
    expect(rowToPost({ ...row, post_reports: [] }, 'me', String).reportedBy).toEqual(['other-0', 'other-1']);
  });
  it('decodes base64', () => {
    expect(Array.from(base64ToBytes('SGVsbG8='))).toEqual([72, 101, 108, 108, 111]);
    expect(Array.from(base64ToBytes('data:image/jpeg;base64,AAEC'))).toEqual([0, 1, 2]);
    expect(Array.from(base64ToBytes('QQ=='))).toEqual([65]);
  });
});
