/**
 * Shows how careful to be in a neighborhood, with the plain-language reason
 * and its source, so users can decide for themselves. Reused on attraction
 * cards now and along the route in the itinerary (stage d).
 */
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useState } from 'react';

import type { CautionLevel, NeighborhoodProperties } from '../core/types';
import { focusRing } from './ui';

export const CAUTION_STYLE: Record<CautionLevel, { label: string; bg: string; fg: string; dot: string }> = {
  low: { label: 'Low caution', bg: '#E7F5EC', fg: '#145A32', dot: '#1E9E5A' },
  elevated: { label: 'Elevated caution', bg: '#FFF4CC', fg: '#5C4700', dot: '#E0A100' },
  high: { label: 'High caution', bg: '#FDE7E7', fg: '#8A1F1F', dot: '#D64545' },
  unknown: { label: 'Caution unknown', bg: '#EEF0F2', fg: '#3F4A55', dot: '#8A96A3' },
};

export const CONDITIONS_DISCLAIMER = 'Based on cited public sources. Conditions change: use your own judgment.';
export const UNKNOWN_DISCLAIMER = 'No safety source has been checked for this city. Conditions change: check local advice and use your own judgment.';

export function CautionBadge({ neighborhood, compact }: { neighborhood: NeighborhoodProperties; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const s = CAUTION_STYLE[neighborhood.cautionLevel];
  const afterDark = neighborhood.visitorStatus === 'avoid-after-dark';
  const avoid = neighborhood.visitorStatus === 'avoid';
  const source = neighborhood.statusSources[0];

  return (
    <Pressable
      onPress={() => setOpen((o) => !o)}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      accessibilityLabel={`${s.label} in ${neighborhood.name}. ${neighborhood.cautionReason}`}
      style={(state) => [styles.box, { backgroundColor: s.bg }, focusRing(state)]}
    >
      <View style={styles.row}>
        <View style={[styles.dot, { backgroundColor: s.dot }]} />
        <Text style={[styles.label, { color: s.fg }]}>
          {s.label}
          {avoid ? ' · flagged to avoid' : afterDark ? ' · avoid after dark' : ''}
        </Text>
        <Text style={[styles.more, { color: s.fg }]}>{open ? 'less' : compact ? 'details' : 'why?'}</Text>
      </View>
      {!compact || open ? <Text style={[styles.reason, { color: s.fg }]}>{neighborhood.cautionReason}</Text> : null}
      {open ? (
        <View style={styles.detail}>
          {source ? (
            <Text style={[styles.small, { color: s.fg }]}>
              Source: {source.publisher}, "{source.title}" (checked {source.accessed})
            </Text>
          ) : null}
          <Text style={[styles.small, { color: s.fg }]}>
            {neighborhood.cautionLevel === 'unknown' ? UNKNOWN_DISCLAIMER : CONDITIONS_DISCLAIMER}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: 8, paddingHorizontal: 10, paddingVertical: 10, marginTop: 8, minHeight: 44, justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4, marginRight: 6 },
  label: { fontSize: 12, fontWeight: '700', flex: 1 },
  more: { fontSize: 12, textDecorationLine: 'underline' },
  reason: { fontSize: 12, marginTop: 2 },
  detail: { marginTop: 4 },
  small: { fontSize: 12, marginTop: 2 },
});
