/** "Use my own address": search an address in the city and pick it as a start or return point. */
import { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Text } from './Text';

import type { AddressResult } from '../core/address';
import type { BBox } from '../core/types';
import { searchAddresses } from '../services/address';
import { colors } from './theme';
import { TextField } from './ui';

export function AddressSearch({
  bbox,
  cityName,
  label,
  onPick,
}: {
  bbox: BBox;
  cityName: string;
  label: string;
  onPick: (a: AddressResult) => void;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<AddressResult[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const last = useRef(0);

  const search = async () => {
    const q = query.trim();
    if (busy || Date.now() - last.current < 1100) return;
    if (q.length < 3) return setError('Type at least 3 characters, like a street name and number.');
    last.current = Date.now();
    setBusy(true);
    setError(undefined);
    try {
      const r = await searchAddresses(q, bbox);
      setResults(r);
      if (!r.length) setError(`No address matching "${q}" found in ${cityName}. Try the street name and number, or a well-known place nearby.`);
    } catch (e) {
      setResults(undefined);
      setError(`Address search isn't reachable right now (${(e as Error).message}). You can still pick one of the places above.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.box}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.row}>
        <TextField
          value={query}
          onChangeText={setQuery}
          onSubmitEditing={search}
          placeholder={`Address in ${cityName}`}
          returnKeyType="search"
          autoCorrect={false}
          accessibilityLabel={label}
          style={{ flex: 1 }}
        />
        <Pressable onPress={search} accessibilityRole="button" accessibilityLabel="Search address" style={[styles.btn, (busy || query.trim().length < 3) && { opacity: 0.5 }]}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnText}>Search</Text>}
        </Pressable>
      </View>
      {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
      {results?.length ? (
        <View style={styles.results}>
          {results.map((r) => (
            <Pressable
              key={r.full}
              onPress={() => {
                onPick(r);
                setResults(undefined);
                setQuery('');
                setError(undefined);
              }}
              accessibilityRole="button"
              accessibilityLabel={`Use ${r.full}`}
              style={styles.result}
            >
              <Text style={styles.resultName}>{r.name}</Text>
              <Text style={styles.resultFull} numberOfLines={2}>{r.full}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      <Text style={styles.small}>Address search by OpenStreetMap Nominatim. Only runs when you press Search.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { marginTop: 10 },
  label: { fontSize: 13, fontWeight: '600', color: colors.muted, marginBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center' },
  btn: { marginLeft: 8, backgroundColor: colors.primary, borderRadius: 10, paddingHorizontal: 16, paddingVertical: 11, minWidth: 84, alignItems: 'center' },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  error: { marginTop: 8, color: colors.dangerText, backgroundColor: colors.dangerBg, borderRadius: 8, padding: 8, fontSize: 13 },
  results: { marginTop: 8, borderWidth: 1, borderColor: colors.border, borderRadius: 10, overflow: 'hidden' },
  result: { paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border, backgroundColor: '#fff' },
  resultName: { fontSize: 15, fontWeight: '600', color: colors.text },
  resultFull: { fontSize: 12, color: colors.muted, marginTop: 1 },
  small: { color: colors.muted, fontSize: 11, marginTop: 4 },
});
