/**
 * Shared interface pieces: one Button, Pill, IconButton, TextField, Toast and
 * Screen, built on the theme tokens, so touch targets, focus rings and spacing
 * are the same on every screen.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type PressableProps,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { colors, space, TOUCH, type } from './theme';

type PressState = { pressed: boolean; focused?: boolean; hovered?: boolean };

/** A clearly visible keyboard focus ring (react-native-web reports `focused`). */
export function focusRing(state: unknown): ViewStyle {
  const s = state as PressState;
  return s.focused
    ? ({ outlineStyle: 'solid', outlineWidth: 3, outlineColor: colors.link, outlineOffset: 2 } as ViewStyle)
    : {};
}

type Variant = 'solid' | 'outline' | 'soft' | 'danger';

export function Button({
  title,
  onPress,
  disabled,
  variant = 'solid',
  small,
  accessibilityLabel,
  style,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  variant?: Variant;
  small?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: !!disabled }}
      style={(state) => [
        styles.btn,
        small && styles.btnSmall,
        variant === 'outline' && styles.outline,
        variant === 'soft' && styles.soft,
        variant === 'danger' && styles.danger,
        (state as PressState).pressed && { opacity: 0.8 },
        disabled && styles.disabled,
        focusRing(state),
        style,
      ]}
    >
      <Text
        style={[
          styles.btnText,
          small && styles.btnTextSmall,
          (variant === 'outline' || variant === 'soft') && { color: colors.primary },
          variant === 'danger' && { color: colors.nope },
        ]}
      >
        {title}
      </Text>
    </Pressable>
  );
}

/** A chip you can switch on and off (checkbox) or choose one of (radio). */
export function Pill({
  label,
  on,
  onPress,
  role = 'checkbox',
  disabled,
}: {
  label: string;
  on: boolean;
  onPress: () => void;
  role?: 'checkbox' | 'radio' | 'button';
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole={role}
      accessibilityState={role === 'radio' ? { checked: on, disabled } : role === 'checkbox' ? { checked: on, disabled } : { selected: on, disabled }}
      style={(state) => [styles.pill, on && styles.pillOn, disabled && styles.disabled, focusRing(state)]}
    >
      <Text style={[styles.pillText, on && { color: colors.primaryText, fontWeight: '600' }]}>{label}</Text>
    </Pressable>
  );
}

/** A small symbol button (✕, ↑, ↓) with a 44-point touch area. */
export function IconButton({
  label,
  glyph,
  onPress,
  disabled,
  color,
}: {
  label: string;
  glyph: string;
  onPress: () => void;
  disabled?: boolean;
  color?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      style={(state) => [styles.icon, disabled && styles.disabled, focusRing(state)]}
    >
      <Text style={{ color: color ?? colors.muted, fontSize: 18 }}>{glyph}</Text>
    </Pressable>
  );
}

/** Small action chip used in lists (Notes, Done, Swap, Remove). */
export function ChipButton({
  label,
  a11y,
  onPress,
  disabled,
  danger,
}: {
  label: string;
  a11y?: string;
  onPress: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={a11y ?? label}
      style={(state) => [styles.chipBtn, disabled && { opacity: 0.35 }, focusRing(state)]}
    >
      <Text style={[styles.chipBtnText, danger && { color: colors.dangerText }]}>{label}</Text>
    </Pressable>
  );
}

export function TextField(props: TextInputProps) {
  return (
    <TextInput
      placeholderTextColor={colors.muted}
      {...props}
      style={[styles.input, props.style]}
    />
  );
}

/**
 * A text field that saves when you leave it or press enter. It keeps its own text, so it
 * works the same on phones and in the browser (react-native-web never fires onEndEditing).
 * `value` is the saved value; the field follows it when it changes from outside.
 */
export function CommitField({
  value,
  onCommit,
  ...rest
}: Omit<TextInputProps, 'value' | 'onChangeText' | 'defaultValue'> & { value: string; onCommit: (text: string) => void }) {
  const [text, setText] = useState(value);
  const last = useRef(value);
  useEffect(() => {
    setText(value);
    last.current = value;
  }, [value]);
  const commit = () => {
    if (text === last.current) return;
    last.current = text;
    onCommit(text);
  };
  return (
    <TextField
      {...rest}
      value={text}
      onChangeText={setText}
      onBlur={(e) => {
        commit();
        rest.onBlur?.(e);
      }}
      onSubmitEditing={commit}
      onEndEditing={commit}
    />
  );
}

/** A message pinned to the bottom of the screen, gone after a few seconds. Optional Undo. */
export function Toast({
  message,
  actionLabel,
  onAction,
  onDismiss,
  ms = 6000,
}: {
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
  onDismiss: () => void;
  ms?: number;
}) {
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(onDismiss, ms);
    return () => clearTimeout(t);
  }, [message, ms, onDismiss]);
  if (!message) return null;
  return (
    <View style={styles.toastWrap} pointerEvents="box-none">
      <View style={styles.toast} accessibilityRole="alert" accessibilityLiveRegion="polite">
        <Text style={styles.toastText}>{message}</Text>
        {actionLabel && onAction ? (
          <Pressable
            onPress={() => {
              onAction();
              onDismiss();
            }}
            accessibilityRole="button"
            style={(state) => [styles.toastAction, focusRing(state)]}
          >
            <Text style={styles.toastActionText}>{actionLabel}</Text>
          </Pressable>
        ) : null}
        <Pressable onPress={onDismiss} accessibilityRole="button" accessibilityLabel="Dismiss" style={styles.toastX}>
          <Text style={{ color: '#fff', fontSize: 16 }}>✕</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** A scrolling page, centered and no wider than 640 so desktop matches phone proportions. */
export function Screen({
  children,
  overlay,
  contentStyle,
}: {
  children: ReactNode;
  overlay?: ReactNode;
  contentStyle?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={[styles.screenContent, contentStyle]} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
      {overlay}
    </View>
  );
}

/** Centered message for "nothing here yet" and loading states. */
export function Centered({ children }: { children: ReactNode }) {
  return <View style={styles.centered}>{children}</View>;
}

export const textStyles: Record<'display' | 'title' | 'heading' | 'body' | 'caption' | 'micro', TextStyle> = {
  display: { ...type.display, color: colors.text },
  title: { ...type.title, color: colors.text },
  heading: { ...type.heading, color: colors.text },
  body: { ...type.body, color: colors.text },
  caption: { ...type.caption, color: colors.muted },
  micro: { ...type.micro, color: colors.muted },
};

export type { PressableProps };

const styles = StyleSheet.create({
  btn: {
    backgroundColor: colors.primary,
    minHeight: TOUCH,
    paddingVertical: 12,
    paddingHorizontal: space.lg,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnSmall: { minHeight: 36, paddingVertical: 6, paddingHorizontal: space.md, borderRadius: 999 },
  outline: { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: colors.primary },
  soft: { backgroundColor: colors.selectedBg },
  danger: { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: colors.nope },
  disabled: { opacity: 0.4 },
  btnText: { color: colors.primaryText, fontSize: 16, fontWeight: '700' },
  btnTextSmall: { fontSize: 14 },
  pill: {
    minHeight: 36,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 18,
    paddingHorizontal: space.md,
    paddingVertical: 6,
    marginRight: space.sm,
    marginBottom: space.sm,
    backgroundColor: colors.bg,
  },
  pillOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  pillText: { color: colors.text, fontSize: 14 },
  icon: { minWidth: TOUCH, minHeight: TOUCH, alignItems: 'center', justifyContent: 'center' },
  chipBtn: {
    minHeight: 36,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: space.md,
    marginRight: space.sm,
    marginBottom: space.sm,
  },
  chipBtnText: { fontSize: 13, color: colors.text, fontWeight: '600' },
  input: {
    minWidth: 0,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: space.md,
    paddingVertical: 10,
    fontSize: 16,
    color: colors.text,
    backgroundColor: colors.bg,
    marginBottom: space.sm,
  },
  toastWrap: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: space.md, alignItems: 'center' },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.ink,
    borderRadius: 12,
    paddingLeft: space.lg,
    paddingVertical: space.sm,
    maxWidth: 560,
    width: '100%',
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 6,
  },
  toastText: { color: '#fff', fontSize: 14, flex: 1, paddingVertical: space.xs },
  toastAction: { minHeight: 40, justifyContent: 'center', paddingHorizontal: space.md },
  toastActionText: { color: '#9BE3C0', fontWeight: '800', fontSize: 14 },
  toastX: { minWidth: 40, minHeight: 40, alignItems: 'center', justifyContent: 'center' },
  screenContent: { padding: space.lg, paddingBottom: 96, maxWidth: 640, width: '100%', alignSelf: 'center' },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl },
});
