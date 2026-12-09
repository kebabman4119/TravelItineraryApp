import { Pressable, StyleSheet, Text } from 'react-native';

import { colors } from './theme';

export function PrimaryButton({
  title,
  onPress,
  disabled,
  variant = 'solid',
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  variant?: 'solid' | 'outline';
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={[styles.btn, variant === 'outline' && styles.outline, disabled && styles.disabled]}
    >
      <Text style={[styles.text, variant === 'outline' && styles.outlineText]}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: { backgroundColor: colors.primary, paddingVertical: 14, borderRadius: 12, alignItems: 'center' },
  outline: { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: colors.primary },
  disabled: { opacity: 0.4 },
  text: { color: colors.primaryText, fontSize: 16, fontWeight: '700' },
  outlineText: { color: colors.primary },
});
