/**
 * The app's Text: React Native's Text with the brand fonts applied. Screens keep writing
 * `fontWeight`; this picks the matching Inter file (custom fonts on phones need one file
 * per weight). A style that names its own fontFamily (the Fraunces display face) is left as is.
 */
import { createContext, useContext } from 'react';
import { Text as RNText, StyleSheet, type TextProps, type TextStyle } from 'react-native';

import { fonts } from './theme';

const BY_WEIGHT: Record<string, string> = {
  '100': fonts.regular,
  '200': fonts.regular,
  '300': fonts.regular,
  '400': fonts.regular,
  normal: fonts.regular,
  '500': fonts.medium,
  '600': fonts.semibold,
  '700': fonts.bold,
  '800': fonts.bold,
  '900': fonts.bold,
  bold: fonts.bold,
};

/** The font of the Text around this one, so nested Text keeps bold or serif unless it says otherwise. */
const Parent = createContext<string | undefined>(undefined);

export function brandFont(style: TextStyle | undefined, inherited?: string): TextStyle {
  const s = style ?? {};
  if (s.fontFamily) return { fontWeight: 'normal' };
  if (s.fontWeight == null && inherited) return { fontFamily: inherited, fontWeight: 'normal' };
  return { fontFamily: BY_WEIGHT[String(s.fontWeight ?? '400')] ?? fonts.regular, fontWeight: 'normal' };
}

export function Text({ style, ...rest }: React.ComponentProps<typeof RNText>) {
  const inherited = useContext(Parent);
  const flat = StyleSheet.flatten(style) as TextStyle | undefined;
  const f = brandFont(flat, inherited);
  const family = flat?.fontFamily ?? f.fontFamily;
  return (
    <Parent.Provider value={family}>
      <RNText {...rest} style={[style, f]} />
    </Parent.Provider>
  );
}

export type { TextProps };
