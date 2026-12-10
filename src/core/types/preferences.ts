import type { Category } from './attraction';

export type SwipeDecision = 'like' | 'dislike' | 'superlike';

export interface SwipeRecord {
  attractionId: string;
  decision: SwipeDecision;
  /** ISO timestamp. */
  at: string;
}

/**
 * Simple weighted scores per category and tag, updated after each swipe.
 * Stage (b) defines the update rule; stored locally on device.
 */
export interface PreferenceProfile {
  version: 1;
  categoryWeights: Partial<Record<Category, number>>;
  tagWeights: Record<string, number>;
  /** Kept in order so "undo" can pop the last one and recompute. */
  swipes: SwipeRecord[];
}
