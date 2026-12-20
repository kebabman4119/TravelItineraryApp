import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from './Text';

import { colors, fonts } from './theme';

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      <View style={styles.body}>{children}</View>
    </View>
  );
}

export function Row({ children }: { children: ReactNode }) {
  return <View style={styles.row}>{children}</View>;
}

const styles = StyleSheet.create({
  // No box: sections sit on the paper, split by a hairline, so the page reads like a page and not a stack of cards.
  field: { paddingVertical: 18, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  label: { fontSize: 20, fontFamily: fonts.display, letterSpacing: -0.2, color: colors.text },
  hint: { fontSize: 13, lineHeight: 18, color: colors.muted, marginTop: 3 },
  body: { marginTop: 12 },
  row: { flexDirection: 'row', flexWrap: 'wrap' },
});
