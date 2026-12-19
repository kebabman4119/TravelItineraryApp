import type { Category, CostLevel } from '../core/types';

export const colors = {
  bg: '#FFFFFF',
  surface: '#F3F5F7',
  border: '#DDE2E7',
  text: '#16202A',
  muted: '#5E6B78',
  primary: '#0B6E4F',
  primaryText: '#FFFFFF',
  like: '#1E9E5A',
  nope: '#D64545',
  /** Must-do star. Darker than a typical amber so it passes 3:1 on white. */
  star: '#A87400',
  warn: '#9A5B00',
  warnBg: '#FFF4CC',
  warnText: '#5C4700',
  dangerBg: '#FDE7E7',
  dangerText: '#8A1F1F',
  link: '#1C5FB8',
  mapsBlue: '#1A5FC0',
  successBg: '#E6F4EC',
  successText: '#0B5E3B',
  selectedBg: '#E8F4EF',
  reservation: '#6B3FA0',
  reservationBg: '#F4EEFA',
  ink: '#16202A',
};

/** Type scale. Nothing in the app is smaller than `micro`. */
export const type = {
  display: { fontSize: 28, fontWeight: '800' as const },
  title: { fontSize: 22, fontWeight: '800' as const },
  heading: { fontSize: 17, fontWeight: '700' as const },
  body: { fontSize: 15 },
  caption: { fontSize: 13 },
  micro: { fontSize: 12 },
};

/** Spacing rhythm: 4 / 8 / 12 / 16 / 24 / 32. */
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };

/** Smallest comfortable touch target, in points. */
export const TOUCH = 44;


/** Card art until a photo source is added: one emoji and color per primary category. */
export const CATEGORY_STYLE: Record<Category, { label: string; emoji: string; color: string }> = {
  food: { label: 'Food', emoji: '🍽️', color: '#F4A259' },
  history: { label: 'History', emoji: '🏛️', color: '#8D6E63' },
  beaches: { label: 'Beaches', emoji: '🏖️', color: '#4FC3F7' },
  shopping: { label: 'Shopping', emoji: '🛍️', color: '#BA68C8' },
  nightlife: { label: 'Nightlife', emoji: '🌙', color: '#5C6BC0' },
  nature: { label: 'Nature', emoji: '🌿', color: '#66BB6A' },
  art: { label: 'Art', emoji: '🎨', color: '#EC407A' },
  'local-markets': { label: 'Local markets', emoji: '🧺', color: '#FFB300' },
  'photo-spots': { label: 'Photo spots', emoji: '📸', color: '#26A69A' },
  architecture: { label: 'Architecture', emoji: '🏰', color: '#78909C' },
  museums: { label: 'Museums', emoji: '🖼️', color: '#7E57C2' },
};

export const COST_LABEL: Record<CostLevel, string> = { 0: 'Free', 1: '$', 2: '$$', 3: '$$$' };
