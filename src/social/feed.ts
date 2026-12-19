/** Pure feed rules: checking a new post, sorting, hiding, place summaries, "5 min ago". */
import type { NewPost, Post, PostKind } from './types';

export const LIMITS = {
  /** Snapshots and happening posts are a short take; reviews can say more. */
  shortText: 280,
  reviewText: 1500,
  minReviewText: 10,
  placeName: 80,
  authorName: 40,
  /** A post with this many reports from different people is hidden for everyone. */
  hideAfterReports: 3,
};

/** How long a "happening now" post stays live, picked when posting. */
export const HAPPENING_HOURS = [1, 3, 8] as const;

export const KIND_LABEL: Record<PostKind, string> = {
  review: 'Review',
  snap: 'Snapshot',
  happening: 'Happening now',
};

export type SortMode = 'latest' | 'top' | 'now';

export function maxText(kind: PostKind): number {
  return kind === 'review' ? LIMITS.reviewText : LIMITS.shortText;
}

/** Problems that stop a post from being sent, in plain words. Empty = OK. */
export function checkPost(p: Partial<NewPost>): string[] {
  const errors: string[] = [];
  const text = (p.text ?? '').trim();
  const kind = p.kind;
  if (!kind) errors.push('Pick what kind of post this is.');
  if (!(p.placeName ?? '').trim()) errors.push('Say which place this is about.');
  else if ((p.placeName ?? '').trim().length > LIMITS.placeName) errors.push(`Keep the place name under ${LIMITS.placeName} characters.`);
  if (!(p.author?.name ?? '').trim()) errors.push('Add a display name first.');
  if (kind) {
    if (text.length > maxText(kind)) errors.push(`Keep it under ${maxText(kind)} characters.`);
    if (kind === 'review') {
      if (!p.rating || p.rating < 1 || p.rating > 5 || !Number.isInteger(p.rating)) errors.push('Give it 1 to 5 stars.');
      if (text.length < LIMITS.minReviewText) errors.push('Write a few words about it.');
    }
    if (kind === 'snap' && !p.photoUri) errors.push('Add a photo.');
    if (kind === 'happening') {
      if (!text) errors.push("Say what's going on.");
      if (!p.endsAt) errors.push('Pick how long it lasts.');
    }
  }
  return errors;
}

export function endsAtFrom(now: Date, hours: number): string {
  return new Date(now.getTime() + hours * 3600_000).toISOString();
}

export function isLive(p: Post, now: Date): boolean {
  return p.kind === 'happening' && !!p.endsAt && new Date(p.endsAt).getTime() > now.getTime();
}

/** Hidden for this viewer: reported by them, or by enough people. Your own posts always show to you. */
export function isHidden(p: Post, viewerId: string): boolean {
  if (p.author.id === viewerId) return false;
  return p.reportedBy.includes(viewerId) || p.reportedBy.length >= LIMITS.hideAfterReports;
}

const t = (p: Post) => new Date(p.createdAt).getTime();

/**
 * Ranked by helpful votes, gently discounted by age, so a great post from last
 * month doesn't sit on top forever but still beats a new post nobody liked.
 */
export function topScore(p: Post, now: Date): number {
  const days = Math.max(0, (now.getTime() - t(p)) / 86_400_000);
  return (p.helpfulBy.length + 1) / Math.pow(days + 2, 0.8);
}

/**
 * The posts a viewer sees, in order.
 * latest: newest first. top: most helpful (age-weighted).
 * now: live "happening now" posts first, then snapshots from the last 6 hours, newest first.
 */
export function arrangeFeed(posts: Post[], mode: SortMode, viewerId: string, now: Date, placeId?: string): Post[] {
  let list = posts.filter((p) => !isHidden(p, viewerId) && (!placeId || p.placeId === placeId));
  if (mode === 'now') {
    const recent = now.getTime() - 6 * 3600_000;
    list = list.filter((p) => isLive(p, now) || (p.kind === 'snap' && t(p) >= recent));
    return list.sort((a, b) => Number(isLive(b, now)) - Number(isLive(a, now)) || t(b) - t(a));
  }
  if (mode === 'top') return list.sort((a, b) => topScore(b, now) - topScore(a, now) || t(b) - t(a));
  return list.sort((a, b) => t(b) - t(a));
}

/** Key for a place in summaries and links: its id, or "name:<lowercase name>" for spots not in the city's list. */
export function placeKey(p: Pick<Post, 'placeId' | 'placeName'>): string {
  return p.placeId ?? `name:${p.placeName.trim().toLowerCase()}`;
}

export function matchesPlace(p: Post, key: string): boolean {
  return placeKey(p) === key;
}

export interface PlaceSummary {
  placeId: string;
  placeName: string;
  posts: number;
  reviews: number;
  /** Average stars, one decimal, when there is at least one review. */
  rating?: number;
  live: number;
  lastAt: string;
  /** Newest photo posted there. */
  photoUri?: string;
}

/** One line per place people have posted about, most active first. Hidden posts don't count. */
export function summarizePlaces(posts: Post[], viewerId: string, now: Date): PlaceSummary[] {
  const by = new Map<string, Post[]>();
  for (const p of posts) {
    if (isHidden(p, viewerId)) continue;
    const key = placeKey(p);
    by.set(key, [...(by.get(key) ?? []), p]);
  }
  const out: PlaceSummary[] = [];
  for (const [key, list] of by) {
    list.sort((a, b) => t(b) - t(a));
    const stars = list.filter((p) => p.kind === 'review' && p.rating).map((p) => p.rating!);
    out.push({
      placeId: key,
      placeName: list[0].placeName,
      posts: list.length,
      reviews: stars.length,
      rating: stars.length ? Math.round((stars.reduce((a, b) => a + b, 0) / stars.length) * 10) / 10 : undefined,
      live: list.filter((p) => isLive(p, now)).length,
      lastAt: list[0].createdAt,
      photoUri: list.find((p) => p.photoUri)?.photoUri,
    });
  }
  return out.sort((a, b) => b.live - a.live || b.posts - a.posts || b.lastAt.localeCompare(a.lastAt));
}

/** "just now", "5 min ago", "3 h ago", "2 d ago", then a date. */
export function timeAgo(iso: string, now: Date): string {
  const s = Math.max(0, (now.getTime() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 7 * 86_400) return `${Math.floor(s / 86_400)} d ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/** "Ends in 40 min" / "Ended 2 h ago". */
export function endsLabel(endsAt: string, now: Date): string {
  const m = Math.round((new Date(endsAt).getTime() - now.getTime()) / 60_000);
  if (m <= 0) return `Ended ${timeAgo(endsAt, now)}`;
  if (m < 60) return `Ends in ${m} min`;
  return `Ends in ${Math.round(m / 60)} h`;
}

export function newId(now: Date = new Date()): string {
  return `${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
