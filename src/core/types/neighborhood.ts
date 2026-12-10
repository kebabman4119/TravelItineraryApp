import type { AreaGeometry } from './geo';

/**
 * How visitors should treat a neighborhood when routing.
 * MUST come from cited sources (official travel advisories, tourism boards,
 * published police or crime data). NEVER from demographic data.
 */
export const VISITOR_STATUSES = ['recommended', 'fine', 'avoid-after-dark', 'avoid', 'unknown'] as const;
export type VisitorStatus = (typeof VISITOR_STATUSES)[number];

/**
 * How careful a visitor should be, so they can decide for themselves.
 * Same sourcing rule as VisitorStatus: cited sources only, never demographics,
 * never an invented number.
 *  - low: no source flags the area beyond ordinary petty-crime advice
 *  - elevated: a source flags higher risk (often only at certain times, e.g. late at night)
 *  - high: a source flags serious risk; usually paired with visitorStatus "avoid"
 *  - unknown: no cited source yet (live areas from OpenStreetMap). Never guessed;
 *    paired with visitorStatus "unknown" and treated as unflagged for routing.
 */
export const CAUTION_LEVELS = ['low', 'elevated', 'high', 'unknown'] as const;
export type CautionLevel = (typeof CAUTION_LEVELS)[number];

export interface StatusSource {
  /** Who published it, e.g. "UK Foreign, Commonwealth & Development Office". */
  publisher: string;
  title: string;
  url: string;
  /** ISO date the source was read, "YYYY-MM-DD". */
  accessed: string;
  /** What the source actually says that supports the status (a short quote or paraphrase). */
  supports: string;
}

export interface NeighborhoodProperties {
  /** "<destinationId>:<slug>" */
  id: string;
  destinationId: string;
  name: string;
  /** Short character line, e.g. "colorful historic streets, cafés, street art". */
  character: string;
  /** 2-3 sentences on what makes the area special, shown when it is tapped on the map. */
  description: string;
  tags: string[];
  visitorStatus: VisitorStatus;
  cautionLevel: CautionLevel;
  /** One plain-language line shown on the badge, e.g. "Higher street-crime risk late at night". */
  cautionReason: string;
  /** Why this status, in plain language. */
  statusNote: string;
  /** At least one source is required for every status except "unknown". */
  statusSources: StatusSource[];
  /** Routing prefers legs through neighborhoods with interesting=true. */
  interesting: boolean;
  verified: boolean;
}

export interface NeighborhoodFeature {
  type: 'Feature';
  properties: NeighborhoodProperties;
  geometry: AreaGeometry;
}

export interface NeighborhoodCollection {
  type: 'FeatureCollection';
  /** Top-level metadata so the file is self-describing when opened on its own. */
  metadata: {
    destinationId: string;
    sampleData: boolean;
    notice: string;
    disclaimer: string;
  };
  features: NeighborhoodFeature[];
}
