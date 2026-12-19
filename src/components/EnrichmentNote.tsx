/** Shown while a searched city is still loading restaurants and neighborhoods in the background. */
import { StyleSheet } from 'react-native';
import { Text } from './Text';

import { useTrip } from '../state/TripContext';
import { colors } from './theme';

export function EnrichmentNote() {
  const { cityEnriching, data } = useTrip();
  if (!cityEnriching) return null;
  return (
    <Text style={styles.note} accessibilityLiveRegion="polite">
      Still loading restaurants, bars and neighborhoods for {data?.destination.name ?? 'this city'}. They appear here as soon as they arrive.
    </Text>
  );
}

const styles = StyleSheet.create({
  note: { color: colors.text, backgroundColor: colors.surface, borderRadius: 10, borderLeftWidth: 4, borderLeftColor: colors.muted, paddingVertical: 8, paddingHorizontal: 12, fontSize: 13, marginTop: 8 },
});
