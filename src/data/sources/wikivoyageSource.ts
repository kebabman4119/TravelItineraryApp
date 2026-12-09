/**
 * PLANNED (post-MVP): enrich attractions with descriptions and photos from
 * Wikivoyage ("See"/"Do" listings) and Wikipedia (summary + lead image) via the
 * keyless MediaWiki APIs. Intended to merge onto Overpass results by name and
 * distance, not to be used alone.
 */
import type { AttractionSource } from './types';
import { SourceNotImplementedError } from './types';

export const wikivoyageAttractionSource: AttractionSource = {
  id: 'wikivoyage',
  supports: () => false,
  async getAttractions() {
    throw new SourceNotImplementedError('wikivoyage');
  },
};
