import type { AreaGeometry } from './geo';

/**
 * How visitors should treat a neighborhood when routing.
 * MUST come from cited sources (official travel advisories, tourism boards,
 * published police or crime data). NEVER from demographic data.
 */
export const VISITOR_STATUSES = ['recommended', 'fine', 'avoid-after-dark', 'avoid'] as const;
export type VisitorStatus = (typeof VISITOR_STATUSES)[number];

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
  tags: string[];
  visitorStatus: VisitorStatus;
  /** Why this status, in plain language. */
  statusNote: string;
  /** At least one source is required for every status. */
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
