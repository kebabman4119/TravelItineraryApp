import { Pressable, View } from 'react-native';

import { Icon } from '../../components/Icon';
import { colors } from '../../components/theme';
import { focusRing } from '../../components/ui';

/** Read-only stars, e.g. on a review. */
export function Stars({ value, size = 15 }: { value: number; size?: number }) {
  const full = Math.round(value);
  return (
    <View style={{ flexDirection: 'row' }} accessible accessibilityLabel={`${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Icon key={n} name="star" size={size} color={n <= full ? colors.star : colors.border} fill={n <= full ? colors.star : undefined} />
      ))}
    </View>
  );
}

/** Tap a star to rate 1 to 5. */
export function StarInput({ value, onChange }: { value?: number; onChange: (n: number) => void }) {
  return (
    <View style={{ flexDirection: 'row' }} accessibilityRole="radiogroup" accessibilityLabel="Rating">
      {[1, 2, 3, 4, 5].map((n) => (
        <Pressable
          key={n}
          onPress={() => onChange(n)}
          accessibilityRole="radio"
          accessibilityLabel={`${n} star${n > 1 ? 's' : ''}`}
          accessibilityState={{ checked: value === n }}
          style={(s) => [{ padding: 6 }, focusRing(s)]}
        >
          <Icon name="star" size={32} color={value && n <= value ? colors.star : colors.muted} fill={value && n <= value ? colors.star : undefined} />
        </Pressable>
      ))}
    </View>
  );
}
