/**
 * The shared place feed ("Wayside Local"): travelers post a review, a photo with a
 * short take, or what is happening right now at a spot in a city. Other people in
 * that city scroll the posts, newest or most helpful first.
 */

/** review = stars + a written opinion; snap = a photo + a one-line take; happening = live, expires. */
export type PostKind = 'review' | 'snap' | 'happening';

export interface Author {
  id: string;
  name: string;
}

export interface Post {
  id: string;
  cityId: string;
  /** The attraction the post is about (an id from the city's place list), if it is one. */
  placeId?: string;
  /** Shown on the post. For a spot that isn't in the list, what the poster typed. */
  placeName: string;
  kind: PostKind;
  text: string;
  /** 1 to 5. Required on reviews, not used on the others. */
  rating?: number;
  /** Image the poster attached (a file/https URI, or a data URI on web). */
  photoUri?: string;
  author: Author;
  /** ISO time. */
  createdAt: string;
  /** Happening posts only: when it stops showing under "Happening now". */
  endsAt?: string;
  /** Ids of people who marked it helpful. */
  helpfulBy: string[];
  /**
   * Who reported it. The on-device store keeps real ids; the shared store only tells
   * a viewer about their own report, so other entries there are stand-ins that only count.
   */
  reportedBy: string[];
}

/** A picked photo, already shrunk, as base64 JPEG. */
export interface PhotoData {
  base64: string;
  mimeType: string;
}

export type NewPost = Omit<Post, 'id' | 'createdAt' | 'helpfulBy' | 'reportedBy'>;

/** Where posts are kept. The on-device store is the first; a shared backend plugs in behind the same calls. */
export interface FeedStore {
  /** True when posts are shared between people (a server), false when they stay on this device. */
  readonly shared: boolean;
  listCity(cityId: string): Promise<Post[]>;
  /** `photo` carries the picture's bytes for stores that upload it; `post.photoUri` is the local preview. */
  add(post: NewPost, photo?: PhotoData): Promise<Post>;
  toggleHelpful(cityId: string, postId: string, userId: string): Promise<Post | undefined>;
  report(cityId: string, postId: string, userId: string): Promise<Post | undefined>;
  remove(cityId: string, postId: string, userId: string): Promise<boolean>;
}
