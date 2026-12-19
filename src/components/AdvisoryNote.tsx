/** Country-level UK FCDO advice with its source link. Never a neighborhood rating. */
import { useEffect, useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { Text } from './Text';

import { ADVISORY_DISCLAIMER, FCDO_INDEX_URL } from '../core/advisory';
import { loadAdvisory, type AdvisoryResult } from '../services/advisory';
import { colors } from './theme';

const TONE = {
  none: { bg: colors.successBg, fg: colors.successText, bar: colors.primary },
  parts: { bg: colors.warnBg, fg: colors.warnText, bar: colors.warn },
  'essential-only': { bg: colors.dangerBg, fg: colors.dangerText, bar: colors.nope },
  'avoid-all': { bg: colors.dangerBg, fg: colors.dangerText, bar: colors.nope },
} as const;

export function AdvisoryNote({ country }: { country: string }) {
  const [res, setRes] = useState<AdvisoryResult>();
  useEffect(() => {
    let alive = true;
    setRes(undefined);
    loadAdvisory(country).then((r) => alive && setRes(r));
    return () => {
      alive = false;
    };
  }, [country]);

  if (!country) return null;
  if (!res) return <Text style={styles.small}>Checking the UK government’s travel advice for {country}…</Text>;
  if (res.state === 'unavailable') {
    return (
      <View style={[styles.box, { backgroundColor: colors.surface, borderLeftColor: colors.muted }]}>
        <Text style={styles.title}>Country travel advice</Text>
        <Text style={styles.text}>Couldn’t check it right now ({res.reason}). Read your government’s current advice before you go.</Text>
        <Pressable onPress={() => Linking.openURL(FCDO_INDEX_URL)} accessibilityRole="link"><Text style={styles.link}>UK travel advice, all countries ↗</Text></Pressable>
      </View>
    );
  }
  const a = res.advisory;
  const tone = TONE[a.level];
  return (
    <View style={[styles.box, { backgroundColor: tone.bg, borderLeftColor: tone.bar }]}>
      <Text style={[styles.title, { color: tone.fg }]}>Country travel advice: {a.country}</Text>
      <Text style={[styles.text, { color: tone.fg }]}>{a.summary}</Text>
      <Pressable onPress={() => Linking.openURL(a.url)} accessibilityRole="link" accessibilityLabel={`Open the UK travel advice for ${a.country}`}>
        <Text style={styles.link}>Source: UK FCDO travel advice ↗{a.updatedAt ? ` (updated ${a.updatedAt.slice(0, 10)})` : ''}</Text>
      </Pressable>
      <Text style={[styles.small, { color: tone.fg }]}>
        {ADVISORY_DISCLAIMER}
        {res.stale ? ' Showing the last saved copy; it could not be refreshed.' : ''}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: 10, borderLeftWidth: 4, paddingVertical: 10, paddingHorizontal: 12, marginTop: 12 },
  title: { fontSize: 14, fontWeight: '800', color: colors.text },
  text: { fontSize: 14, lineHeight: 20, marginTop: 3, color: colors.text },
  link: { color: colors.link, fontSize: 13, marginTop: 4, paddingVertical: 8, textDecorationLine: 'underline' },
  small: { fontSize: 12, color: colors.muted, marginTop: 4 },
});
