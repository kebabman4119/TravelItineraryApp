import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from './Text';

import { colors } from './theme';
import { TimeValue } from './TimeValue';
import { focusRing } from './ui';

interface Props {
  value: string;
  onMinus: () => void;
  onPlus: () => void;
  minusDisabled?: boolean;
  plusDisabled?: boolean;
  label?: string;
  /** For times: tap the value to pick any exact time (minutes after midnight). */
  onPick?: (minutes: number) => void;
  min?: string;
  max?: string;
}

/** Big-target +/- control. For times, − and + move to the previous or next quarter hour and the value itself opens a time picker. */
export function Stepper({ value, onMinus, onPlus, minusDisabled, plusDisabled, label, onPick, min, max }: Props) {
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
      {onPick ? (
        <TimeValue value={value} onPick={onPick} label={label ?? 'time'} min={min} max={max} />
      ) : (
        <Text style={styles.value} accessibilityLabel={label ? `${label}: ${value}` : value}>
          {value}
        </Text>
      )}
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
