import type { Category, CostLevel } from '../core/types';
import type { IconName } from './Icon';

/**
 * Brand: "Golden Hour". Warm paper, ink, terracotta and deep teal, like a travel
 * magazine. Every color pair used for text passes WCAG AA (4.5:1) on its background.
 */
export const colors = {
  /** Page background: warm paper. */
  bg: '#FBF7F1',
  /** Raised cards and inputs. */
  card: '#FFFFFF',
  /** Quiet fills: stat tiles, segmented controls, info boxes. */
  surface: '#F3ECE2',
  border: '#E7DDD0',
  text: '#231C17',
  muted: '#6E6259',
  /** Terracotta: the main action color. */
  primary: '#B4462F',
  primaryText: '#FFFFFF',
  primaryDark: '#8F3E2A',
  /** Deep teal: secondary accent (links, map areas, info). */
  accent: '#1F4E5F',
  accentSoft: '#E3EEF0',
  /** Warm sun yellow, for small highlights only (never text on paper). */
  sun: '#E9A23B',
  like: '#2F7D55',
  nope: '#B23A3A',
  /** Must-do star. Darker than a typical amber so it passes 3:1 on paper. */
  star: '#A87400',
  warn: '#9A5B00',
  warnBg: '#FCF0D6',
  warnText: '#5C4300',
  dangerBg: '#FBE6E1',
  dangerText: '#862B22',
  link: '#1F4E5F',
  mapsBlue: '#1F4E5F',
  successBg: '#E5F0E8',
  successText: '#1E5A3A',
  selectedBg: '#F6E4DD',
  reservation: '#6B3F7A',
  reservationBg: '#F2EAF4',
  ink: '#231C17',
  /** Near-black for the live "now" bar and photo scrims. */
  night: '#1A1411',
  /** Soft green that reads on dark photos and the night bar. */
  glow: '#8FE0A8',
};

/**
 * Fonts. Display = Fraunces (serif headlines), text = Inter. The shared Text component
 * maps fontWeight to the matching Inter file, so screens keep writing fontWeight.
 */
export const fonts = {
  display: 'Fraunces_600SemiBold',
  displayBold: 'Fraunces_700Bold',
  /** Italic serif for tips and quotes ("Order a bica at the bar"). */
  displayItalic: 'Fraunces_400Regular_Italic',
  /** Handwriting, only for labels on the sketched map. */
  hand: 'Caveat_700Bold',
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
};

/** Type scale. Nothing in the app is smaller than `micro`. */
export const type = {
  display: { fontSize: 30, fontFamily: fonts.display, letterSpacing: -0.5, lineHeight: 36 },
  title: { fontSize: 23, fontFamily: fonts.display, letterSpacing: -0.3, lineHeight: 29 },
  heading: { fontSize: 17, fontWeight: '700' as const },
  body: { fontSize: 15 },
  caption: { fontSize: 13 },
  micro: { fontSize: 12 },
};

/** Spacing rhythm: 4 / 8 / 12 / 16 / 24 / 32. */
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };

/** Corner radii. */
export const radius = { sm: 10, md: 14, lg: 18, xl: 24, pill: 999 };

/** Soft, warm shadows (iOS/web) with matching Android elevation. */
export const shadow = {
  card: { shadowColor: '#3A2A1A', shadowOpacity: 0.08, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 3 },
  raised: { shadowColor: '#3A2A1A', shadowOpacity: 0.16, shadowRadius: 24, shadowOffset: { width: 0, height: 12 }, elevation: 8 },
};

/** Brand colors for every Switch (pass with a spread: <Switch {...SWITCH_COLORS} />). */
export const SWITCH_COLORS = {
  trackColor: { false: '#D9CFC2', true: colors.primary },
  thumbColor: '#FFFFFF',
  activeThumbColor: '#FFFFFF',
  ios_backgroundColor: '#D9CFC2',
};

/** Smallest comfortable touch target, in points. */
export const TOUCH = 44;


/** Icon (Lucide name) and color per primary category: used on cards, chips and plan stops. */
export const CATEGORY_STYLE: Record<Category, { label: string; emoji: string; icon: IconName; color: string }> = {
  food: { label: 'Food', emoji: '🍽️', icon: 'utensils', color: '#C8693A' },
  history: { label: 'History', emoji: '🏛️', icon: 'landmark', color: '#8C5A3C' },
  beaches: { label: 'Beaches', emoji: '🏖️', icon: 'umbrella', color: '#2F7F95' },
  shopping: { label: 'Shopping', emoji: '🛍️', icon: 'shopping-bag', color: '#9C4F6B' },
  nightlife: { label: 'Nightlife', emoji: '🌙', icon: 'moon', color: '#3E4A78' },
  nature: { label: 'Nature', emoji: '🌿', icon: 'trees', color: '#4E7B4A' },
  art: { label: 'Art', emoji: '🎨', icon: 'palette', color: '#B04A5A' },
  'local-markets': { label: 'Local markets', emoji: '🧺', icon: 'store', color: '#B37A1F' },
  'photo-spots': { label: 'Photo spots', emoji: '📸', icon: 'camera', color: '#1F6E6A' },
  architecture: { label: 'Architecture', emoji: '🏰', icon: 'building-2', color: '#5E6A73' },
  museums: { label: 'Museums', emoji: '🖼️', icon: 'image', color: '#6B4E8A' },
};

export const COST_LABEL: Record<CostLevel, string> = { 0: 'Free', 1: '$', 2: '$$', 3: '$$$' };
