import type { LatLng } from './geo';

/** The interest chips shown during taste setup. Also the scoring categories. */
export const CATEGORIES = [
  'food',
  'history',
  'beaches',
  'shopping',
  'nightlife',
  'nature',
  'art',
  'local-markets',
  'photo-spots',
  'architecture',
  'museums',
] as const;
export type Category = (typeof CATEGORIES)[number];

/** 0 = free, 1 = $, 2 = $$, 3 = $$$ (relative to the destination). */
export type CostLevel = 0 | 1 | 2 | 3;

export const DAYS_OF_WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type DayOfWeek = (typeof DAYS_OF_WEEK)[number];

/**
 * Local wall-clock times "HH:MM" in the destination's time zone.
 * If close <= open the range runs past midnight (e.g. 18:00-02:00).
 * "24:00" is allowed as a close time.
 */
export interface TimeRange {
  open: string;
  close: string;
}

export interface OpeningHours {
  /** Public space with no gate (squares, viewpoints, streets). Ignores `weekly`. */
  alwaysOpen?: boolean;
  /** Days missing from this map are closed. Several ranges allow lunch breaks. */
  weekly?: Partial<Record<DayOfWeek, TimeRange[]>>;
  /** Human-readable caveats, e.g. "Winter hours shorter (Nov-Feb)". */
  notes?: string;
  /**
   * The source lists no usable hours (common for live OpenStreetMap data), so
   * the UI says "hours not listed, check first". With no `weekly` table the place
   * is treated as open; with one, it holds the typical hours that were assumed
   * for that kind of place (bars in the evening, cafés in the day).
   */
  unknown?: boolean;
}

export interface VisitDuration {
  /** Minutes a typical visitor spends. Used by the scheduler by default. */
  typical: number;
  /** Shortest sensible visit; the scheduler may trim to this when time is tight. */
  min: number;
  max: number;
}

export type DataSourceKind = 'seed' | 'osm-overpass' | 'wikivoyage' | 'wikipedia';

export interface SourceRef {
  kind: DataSourceKind;
  /** Source-specific id, e.g. an OSM element id "node/123" or a Wikivoyage page title. */
  ref?: string;
  /** False until a human has checked the record against a primary source. */
  verified: boolean;
}

/** Where a card's text came from, so the card can credit it. */
export interface TextSource {
  /** 'osm-facts' = built by the app from OpenStreetMap tags (no source wrote it as prose). */
  kind: 'seed' | 'wikipedia' | 'wikivoyage' | 'wikidata' | 'osm' | 'osm-facts' | 'google';
  /** Page to credit (article, listing page, OSM element). */
  url?: string;
}

export interface Attraction {
  /** Stable, globally unique id: "<destinationId>:<slug>". */
  id: string;
  destinationId: string;
  name: string;
  /** Primary category first. At least one. */
  categories: Category[];
  /** Free-form lowercase tags used for finer preference scoring (e.g. "viewpoint", "tiles"). */
  tags: string[];
  /** 1-2 sentences for the swipe card. */
  description: string;
  /** Where `description` came from. Missing on seed data and older saved cities. */
  descriptionSource?: TextSource;
  /** Short facts mappers recorded ("Outdoor seating", "From 1890"), shown as chips. */
  facts?: string[];
  /** Wikidata item ("Q123"), used to find a photo and a description later. */
  wikidata?: string;
  /** Wikimedia Commons category with pictures of the place (from OSM or Wikidata), without "Category:". */
  commonsCategory?: string;
  /** How many Wikipedia languages have an article on it (from Wikidata). A measure of how famous it is. */
  fame?: number;
  /** One of the city's big, famous sights (see core/fame.ts). Shown first in the deck, tagged "Touristy". */
  touristy?: boolean;
  location: LatLng;
  /** Id of the neighborhood polygon it sits in, if any. */
  neighborhoodId?: string;
  visitMinutes: VisitDuration;
  cost: CostLevel;
  /** Mostly indoors. Used to boost the card when rain is forecast. */
  indoor: boolean;
  /** Can stand in as the meal stop for windows longer than 4 hours. */
  mealStop?: boolean;
  hours: OpeningHours;
  /** Remote image URL. Optional: the UI falls back to a category illustration. */
  photoUrl?: string;
  photoCredit?: string;
  /** Page that shows the photo's author and license (a Wikipedia article or Commons file page). */
  photoPage?: string;
  /** 'nearby': a street-level picture taken near the place, not necessarily of it (labelled so on the card). */
  photoKind?: 'place' | 'nearby';
  website?: string;
  /** When mappers last confirmed the place and its hours ("YYYY", "YYYY-MM" or "YYYY-MM-DD"), from OSM check_date tags. */
  checkedOn?: string;
  source: SourceRef;
}
