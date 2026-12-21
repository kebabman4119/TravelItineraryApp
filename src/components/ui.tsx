/**
 * Shared interface pieces: one Button, Pill, IconButton, TextField, Toast and
 * Screen, built on the theme tokens, so touch targets, focus rings and spacing
 * are the same on every screen.
 */
import { useContext, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type PressableProps,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { Text } from './Text';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { Icon, type IconName } from './Icon';
import { colors, fonts, radius, shadow, space, TOUCH, type } from './theme';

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
  icon,
}: {
  title: string;
  /** Icon after the label (e.g. arrow-right on a "Next" button). */
  icon?: IconName;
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
      {icon ? (
        <Icon
          name={icon}
          size={small ? 16 : 18}
          color={variant === 'solid' ? colors.primaryText : variant === 'danger' ? colors.nope : colors.primary}
          style={{ marginLeft: 8 }}
        />
      ) : null}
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
  icon,
}: {
  label: string;
  icon?: IconName;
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
      {icon ? <Icon name={icon} size={15} color={on ? colors.primaryText : colors.primary} style={{ marginRight: 6 }} /> : null}
      <Text style={[styles.pillText, on && { color: colors.primaryText, fontWeight: '600' }]}>{label}</Text>
    </Pressable>
  );
}

/** A small icon button (close, up, down) with a 44-point touch area. */
export function IconButton({
  label,
  icon,
  onPress,
  disabled,
  color,
}: {
  label: string;
  icon: IconName;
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
      <Icon name={icon} size={18} color={color ?? colors.muted} />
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
  expanded,
}: {
  label: string;
  a11y?: string;
  onPress: () => void;
  disabled?: boolean;
  danger?: boolean;
  /** For a button that shows or hides more options. */
  expanded?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={a11y ?? label}
      accessibilityState={{ disabled: !!disabled, expanded }}
      style={(state) => [
        styles.chipBtn,
        expanded && styles.chipBtnOn,
        (state as PressState).pressed && { backgroundColor: colors.surface },
        disabled && styles.disabled,
        focusRing(state),
      ]}
    >
      <Text style={[styles.chipBtnText, danger && { color: colors.dangerText }]}>{label}</Text>
    </Pressable>
  );
}

/**
 * A text input. Pass `label` for a visible label above it: placeholders vanish as
 * soon as you type, so they never replace a label (it also names the field for screen readers).
 */
export function TextField({ label, containerStyle, ...props }: TextInputProps & { label?: string; containerStyle?: StyleProp<ViewStyle> }) {
  const input = (
    <TextInput
      placeholderTextColor={colors.muted}
      accessibilityLabel={props.accessibilityLabel ?? label}
      {...props}
      style={[styles.input, props.style]}
    />
  );
  if (!label) return input;
  return (
    <View style={containerStyle}>
      <Text style={styles.inputLabel}>{label}</Text>
      {input}
    </View>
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
}: Omit<TextInputProps, 'value' | 'onChangeText' | 'defaultValue'> & {
  value: string;
  onCommit: (text: string) => void;
  label?: string;
  containerStyle?: StyleProp<ViewStyle>;
}) {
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
          <Icon name="x" size={18} color="#fff" />
        </Pressable>
      </View>
    </View>
  );
}

/**
 * A scrolling page, centered and no wider than 640 so desktop matches phone proportions.
 * `footer` stays pinned under the content (the screen's main action), so it is always
 * reachable without scrolling to the end of a long form.
 */
export function Screen({
  children,
  overlay,
  footer,
  contentStyle,
  scrollToTopKey,
  stickyHeaderIndices,
}: {
  children: ReactNode;
  overlay?: ReactNode;
  footer?: ReactNode;
  contentStyle?: StyleProp<ViewStyle>;
  /** When this changes, the page scrolls back to the top. */
  scrollToTopKey?: string;
  /** Children (by index) that stick to the top while scrolling, like the plan's tabs. */
  stickyHeaderIndices?: number[];
}) {
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  useEffect(() => {
    if (scrollToTopKey) scroller.current?.scrollTo({ y: 0, animated: true });
  }, [scrollToTopKey]);
  // The context (not the hook) so a screen still renders where no provider is mounted, as in tests.
  const insets = useContext(SafeAreaInsetsContext) ?? { bottom: 0 };
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        ref={scroller}
        style={{ flex: 1 }}
        contentContainerStyle={[styles.screenContent, footer ? { paddingBottom: space.xl } : null, contentStyle]}
        keyboardShouldPersistTaps="handled"
        stickyHeaderIndices={stickyHeaderIndices}
      >
        {children}
      </ScrollView>
      {footer ? (
        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, space.md) }]}>
          <View style={styles.footerInner}>{footer}</View>
        </View>
      ) : null}
      {overlay}
    </View>
  );
}

/** The one big heading at the top of a screen, with an optional "Step 1 of 3" above it. */
export function PageTitle({ children, step, sub }: { children: ReactNode; step?: string; sub?: ReactNode }) {
  return (
    <View style={{ marginBottom: space.lg }}>
      {step ? <Text style={styles.step}>{step}</Text> : null}
      <Text style={textStyles.display} accessibilityRole="header">
        {children}
      </Text>
      {sub ? <Text style={[textStyles.body, { color: colors.muted, marginTop: space.xs }]}>{sub}</Text> : null}
    </View>
  );
}

/** A heading that starts a section of a screen. */
export function SectionTitle({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  return (
    <Text style={[styles.section, style]} accessibilityRole="header">
      {children}
    </Text>
  );
}

export type Tone = 'info' | 'success' | 'warn' | 'danger';
const TONES: Record<Tone, { bg: string; fg: string; bar: string; icon: IconName }> = {
  info: { bg: colors.accentSoft, fg: colors.accent, bar: colors.accent, icon: 'info' },
  success: { bg: colors.successBg, fg: colors.successText, bar: colors.like, icon: 'check' },
  warn: { bg: colors.warnBg, fg: colors.warnText, bar: colors.warn, icon: 'triangle-alert' },
  danger: { bg: colors.dangerBg, fg: colors.dangerText, bar: colors.nope, icon: 'circle-alert' },
};

/**
 * One look for every message box (warnings, errors, confirmations, tips): a tinted
 * box with a colored edge and a symbol, so meaning never depends on color alone.
 */
export function Notice({
  tone = 'info',
  children,
  alert,
  style,
}: {
  tone?: Tone;
  children: ReactNode;
  /** Read out by screen readers as soon as it appears (errors, results of an action). */
  alert?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const t = TONES[tone];
  return (
    <View
      style={[styles.notice, { backgroundColor: t.bg }, style]}
      accessibilityRole={alert ? 'alert' : undefined}
      accessibilityLiveRegion={alert ? 'polite' : undefined}
    >
      <Icon name={t.icon} size={17} color={t.fg} style={styles.noticeGlyph} />
      <Text style={[styles.noticeText, { color: t.fg }]}>{children}</Text>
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
    minHeight: 52,
    paddingVertical: 12,
    paddingHorizontal: space.lg,
    borderRadius: radius.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnSmall: { minHeight: 40, paddingVertical: 6, paddingHorizontal: space.md, borderRadius: 999 },
  outline: { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: colors.primary },
  soft: { backgroundColor: colors.selectedBg },
  danger: { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: colors.nope },
  disabled: { opacity: 0.4 },
  btnText: { color: colors.primaryText, fontSize: 16, fontWeight: '700', letterSpacing: 0.1 },
  btnTextSmall: { fontSize: 14 },
  pill: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 6,
    marginRight: space.sm,
    marginBottom: space.sm,
    backgroundColor: colors.card,
  },
  pillOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  pillText: { color: colors.text, fontSize: 14, fontWeight: '500' },
  icon: { minWidth: TOUCH, minHeight: TOUCH, alignItems: 'center', justifyContent: 'center' },
  chipBtn: {
    minHeight: 40,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: space.md,
    marginRight: space.sm,
    marginBottom: space.sm,
    backgroundColor: colors.card,
  },
  chipBtnOn: { backgroundColor: colors.selectedBg, borderColor: colors.primary },
  chipBtnText: { fontSize: 14, color: colors.text, fontWeight: '600' },
  input: {
    minWidth: 0,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    paddingVertical: 12,
    fontSize: 16,
    fontFamily: fonts.regular,
    color: colors.text,
    backgroundColor: colors.card,
    marginBottom: space.sm,
  },
  toastWrap: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: space.md, alignItems: 'center' },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.ink,
    borderRadius: radius.md,
    paddingLeft: space.lg,
    paddingVertical: space.sm,
    maxWidth: 560,
    width: '100%',
    ...shadow.raised,
  },
  toastText: { color: '#fff', fontSize: 14, flex: 1, paddingVertical: space.xs },
  toastAction: { minHeight: 40, justifyContent: 'center', paddingHorizontal: space.md },
  toastActionText: { color: '#F5C77E', fontWeight: '800', fontSize: 14 },
  toastX: { minWidth: 40, minHeight: 40, alignItems: 'center', justifyContent: 'center' },
  inputLabel: { fontSize: 13, fontWeight: '600', color: colors.muted, marginBottom: space.xs },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border, backgroundColor: colors.bg, paddingTop: space.md, paddingHorizontal: space.lg },
  footerInner: { maxWidth: 608, width: '100%', alignSelf: 'center' },
  step: { ...type.micro, fontWeight: '700', color: colors.primary, textTransform: 'uppercase', letterSpacing: 1.2, marginBottom: 6 },
  section: { fontFamily: fonts.display, fontSize: 20, letterSpacing: -0.2, color: colors.text, marginTop: space.xl, marginBottom: space.sm },
  notice: { flexDirection: 'row', alignItems: 'flex-start', borderRadius: radius.md, paddingVertical: 12, paddingHorizontal: space.md, marginTop: space.sm },
  noticeGlyph: { marginRight: 10, marginTop: 1 },
  noticeText: { flex: 1, fontSize: 14, lineHeight: 20 },
  screenContent: { padding: space.lg, paddingBottom: 96, maxWidth: 640, width: '100%', alignSelf: 'center' },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl },
});
