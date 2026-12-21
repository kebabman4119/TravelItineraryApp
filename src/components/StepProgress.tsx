/** "Step 2 of 4 · Start" over four short bars: where you are in planning a day. */
import { StyleSheet, View } from 'react-native';

import { Text } from './Text';
import { colors, fonts, space } from './theme';

export const PLAN_STEPS = ['City', 'When', 'Where', 'Interests', 'Swipe'] as const;

/** `light`: white, for sitting on a photo. */
export function StepProgress({ step, light, compact }: { step: 1 | 2 | 3 | 4 | 5; light?: boolean; compact?: boolean }) {
  const label = `Step ${step} of ${PLAN_STEPS.length} · ${PLAN_STEPS[step - 1]}`;
  return (
    <View style={[styles.wrap, compact && { marginBottom: space.sm }]} accessible accessibilityLabel={label}>
      <Text style={[styles.label, light && { color: 'rgba(255,255,255,0.92)' }]}>{label}</Text>
      <View style={styles.bars}>
        {PLAN_STEPS.map((s, i) => (
          <View
            key={s}
            style={[
              styles.seg,
              { backgroundColor: i < step ? (light ? '#fff' : colors.primary) : light ? 'rgba(255,255,255,0.35)' : colors.border },
            ]}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: space.lg },
  label: { fontSize: 12.5, fontFamily: fonts.semibold, color: colors.muted, textAlign: 'right' },
  bars: { flexDirection: 'row', gap: 6, marginTop: 8 },
  seg: { flex: 1, height: 4, borderRadius: 2 },
});
