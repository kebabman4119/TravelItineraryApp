import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors } from './theme';
import { focusRing } from './ui';

interface Props {
  value: string;
  onMinus: () => void;
  onPlus: () => void;
  minusDisabled?: boolean;
  plusDisabled?: boolean;
  label?: string;
}

/** Big-target +/- control. Used for times (15-minute steps), buffer and group size. */
export function Stepper({ value, onMinus, onPlus, minusDisabled, plusDisabled, label }: Props) {
  return (
    <View style={styles.row}>
      <Pressable
        onPress={onMinus}
        disabled={minusDisabled}
        style={(state) => [styles.btn, minusDisabled && styles.disabled, focusRing(state)]}
        accessibilityRole="button"
        accessibilityLabel={`Decrease ${label ?? ''}`}
      >
        <Text style={styles.btnText}>−</Text>
      </Pressable>
      <Text style={styles.value} accessibilityLabel={label ? `${label}: ${value}` : value}>
        {value}
      </Text>
      <Pressable
        onPress={onPlus}
        disabled={plusDisabled}
        style={(state) => [styles.btn, plusDisabled && styles.disabled, focusRing(state)]}
        accessibilityRole="button"
        accessibilityLabel={`Increase ${label ?? ''}`}
      >
        <Text style={styles.btnText}>+</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  btn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: { opacity: 0.35 },
  btnText: { fontSize: 22, color: colors.text, lineHeight: 24 },
  value: { minWidth: 80, textAlign: 'center', fontSize: 18, fontWeight: '600', color: colors.text },
});
