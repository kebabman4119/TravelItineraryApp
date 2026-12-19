import { LIVE_DISCLAIMER } from '../data/sources';
import { Notice } from './ui';

/**
 * Data notice: curated seed cities are SAMPLE DATA TO VERIFY; live cities come
 * straight from OpenStreetMap and Wikipedia with no safety sources checked.
 */
export function SampleDataBanner({ live }: { live?: boolean }) {
  return (
    <Notice tone="warn" style={{ marginTop: 0, marginBottom: 16 }}>
      {live ? LIVE_DISCLAIMER : 'Sample data to verify: places, hours and prices are approximate.'}
    </Notice>
  );
}
