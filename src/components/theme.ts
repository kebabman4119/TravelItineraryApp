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
  star: '#E0A100',
  warnBg: '#FFF4CC',
  warnText: '#5C4700',
  dangerBg: '#FDE7E7',
  dangerText: '#8A1F1F',
};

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
