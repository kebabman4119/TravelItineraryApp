/**
 * Shows how careful to be in a neighborhood, with the plain-language reason
 * and its source, so users can decide for themselves. Reused on attraction
 * cards now and along the route in the itinerary (stage d).
 */
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from './Text';
import { useState } from 'react';

import type { CautionLevel, NeighborhoodProperties } from '../core/types';
import { Icon, type IconName } from './Icon';
import { radius } from './theme';
import { focusRing } from './ui';
import { checkedNoWarning } from '../core/safetyGuide';

export const CAUTION_STYLE: Record<CautionLevel, { label: string; bg: string; fg: string; dot: string; icon: IconName }> = {
  low: { label: 'Low caution', bg: '#E5F0E8', fg: '#1E5A3A', dot: '#2F7D55', icon: 'shield-check' },
  elevated: { label: 'Elevated caution', bg: '#FCF0D6', fg: '#5C4300', dot: '#C98A12', icon: 'shield-alert' },
  high: { label: 'High caution', bg: '#FBE6E1', fg: '#862B22', dot: '#B23A3A', icon: 'shield-alert' },
  unknown: { label: 'Caution unknown', bg: '#EFEAE3', fg: '#4A4039', dot: '#8C8077', icon: 'shield-question' },
};

/** An area whose sources were checked and name no concern: still no level, but not a blank either. */
export const CHECKED_STYLE = { label: 'No area warnings found', bg: '#EFEAE3', fg: '#4A4039', dot: '#8C8077', icon: 'shield' as IconName };

/** The badge style for an area, telling "checked, nothing found" apart from "never checked". */
export function cautionStyle(p: Pick<NeighborhoodProperties, 'cautionLevel' | 'statusSources'>) {
  return checkedNoWarning(p) ? CHECKED_STYLE : CAUTION_STYLE[p.cautionLevel];
}

export const CONDITIONS_DISCLAIMER = 'Based on cited public sources. Conditions change: use your own judgment.';
export const UNKNOWN_DISCLAIMER = 'No safety source has been checked for this city. Conditions change: check local advice and use your own judgment.';

export function CautionBadge({ neighborhood, compact }: { neighborhood: NeighborhoodProperties; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const s = cautionStyle(neighborhood);
  const checked = checkedNoWarning(neighborhood);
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
        <Icon name={s.icon} size={15} color={s.dot} style={{ marginRight: 6 }} />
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
            {checked ? neighborhood.statusNote : neighborhood.cautionLevel === 'unknown' ? UNKNOWN_DISCLAIMER : CONDITIONS_DISCLAIMER}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: radius.sm, paddingHorizontal: 10, paddingVertical: 10, marginTop: 8, minHeight: 44, justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center' },
  label: { fontSize: 12, fontWeight: '700', flex: 1 },
  more: { fontSize: 12, textDecorationLine: 'underline' },
  reason: { fontSize: 12, marginTop: 2 },
  detail: { marginTop: 4 },
  small: { fontSize: 12, marginTop: 2 },
});
