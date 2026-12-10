import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors } from './theme';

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
        style={[styles.btn, minusDisabled && styles.disabled]}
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
        style={[styles.btn, plusDisabled && styles.disabled]}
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
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: { opacity: 0.35 },
  btnText: { fontSize: 22, color: colors.text, lineHeight: 24 },
  value: { minWidth: 80, textAlign: 'center', fontSize: 18, fontWeight: '600', color: colors.text },
});
