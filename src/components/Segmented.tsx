import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors } from './theme';
import { focusRing } from './ui';

interface Props<T extends string> {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}

export function Segmented<T extends string>({ options, value, onChange }: Props<T>) {
  return (
    <View style={styles.row} accessibilityRole="radiogroup">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="radio"
            accessibilityState={{ checked: active }}
            style={(state) => [styles.seg, active && styles.active, focusRing(state)]}
          >
            <Text style={[styles.text, active && styles.activeText]} numberOfLines={1}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', backgroundColor: colors.surface, borderRadius: 10, padding: 3 },
  seg: { flex: 1, paddingVertical: 12, alignItems: 'center', borderRadius: 8 },
  active: { backgroundColor: colors.bg, shadowColor: '#000', shadowOpacity: 0.1, shadowRadius: 3, elevation: 1 },
  text: { color: colors.muted, fontSize: 14 },
  activeText: { color: colors.text, fontWeight: '600' },
});
