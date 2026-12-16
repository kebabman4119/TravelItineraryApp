/**
 * Google Places photos: paste a key, see how much of the free monthly amount is
 * used, and set when the app should stop calling Google. The key stays on this device.
 */
import { useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { MeterBars, useMeter } from '../src/components/GoogleMeter';
import { colors } from '../src/components/theme';
import { capFor, DEFAULT_CAP_SHARE, GOOGLE_SKUS, GOOGLE_SKU_IDS, KEY_STEPS, type GoogleSku } from '../src/core/googlePlaces';
import { checkGoogleKey, setGoogleKey, setGoogleSettings } from '../src/services/googlePlaces';

export default function GoogleSettings() {
  const { state, rows, worst } = useMeter();
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>();
  const [steps, setSteps] = useState(!state.key);

  const save = async () => {
    const k = draft.trim();
    if (!k) return;
    setBusy(true);
    setMsg(undefined);
    const r = await checkGoogleKey(k);
    if (r.ok) {
      await setGoogleKey(k);
      setDraft('');
      setMsg({ ok: true, text: 'Key works and is saved on this device. Google photos will fill in places that have no free photo.' });
    } else setMsg({ ok: false, text: `${r.message} The key was not saved.` });
    setBusy(false);
  };

  const setCap = (sku: GoogleSku, text: string) => {
    const n = Math.floor(Number(text));
    const caps = { ...state.settings.caps };
    if (!text.trim()) delete caps[sku];
    else if (Number.isFinite(n) && n >= 0) caps[sku] = n;
    void setGoogleSettings({ ...state.settings, caps });
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.title}>Google Places photos</Text>
      <Text style={styles.sub}>
        Optional. Without a key the app uses free photos (Wikipedia and Wikimedia Commons). With a key, Google fills in places that have none. It never goes past the limit you set below.
      </Text>

      <Text style={styles.h}>Usage this month</Text>
      {state.key ? (
        <>
          <MeterBars rows={rows} />
          <Text style={styles.small}>
            Counted on this device only, by calendar month in Pacific time (when Google’s month rolls over). Google’s own Billing → Reports page is the official number, so check it too if you use the key elsewhere.
          </Text>
          {state.problem ? <Text style={styles.err}>{state.problem}</Text> : null}
          {worst === 'stopped' ? <Text style={styles.err}>A limit was reached, so Google photos are paused until next month or until you raise the limit.</Text> : null}
        </>
      ) : (
        <Text style={styles.sub}>Add a key below to start counting.</Text>
      )}

      <Text style={styles.h}>API key</Text>
      {state.key ? (
        <View style={styles.row}>
          <Text style={[styles.sub, { flex: 1, marginTop: 0 }]}>Saved on this device (••••{state.key.slice(-4)}).</Text>
          <Pressable onPress={() => { void setGoogleKey(undefined); setMsg(undefined); }} style={styles.danger} accessibilityRole="button">
            <Text style={styles.dangerText}>Remove key</Text>
          </Pressable>
        </View>
      ) : null}
      <TextInput
        value={draft}
        onChangeText={setDraft}
        placeholder={state.key ? 'Paste a new key to replace it' : 'Paste your Google API key'}
        placeholderTextColor={colors.muted}
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry
        accessibilityLabel="Google API key"
        style={styles.input}
      />
      <Pressable onPress={save} disabled={busy || !draft.trim()} style={[styles.btn, (busy || !draft.trim()) && { opacity: 0.5 }]} accessibilityRole="button">
        <Text style={styles.btnText}>{busy ? 'Checking…' : 'Check and save key'}</Text>
      </Pressable>
      {msg ? <Text style={msg.ok ? styles.ok : styles.err}>{msg.text}</Text> : null}
      <Text style={styles.small}>The check uses a search that Google lists as free. The key is never put in the code or in any log.</Text>

      <Text style={styles.h}>Limits</Text>
      <Text style={styles.sub}>
        The app stops calling Google at these numbers per month (default {Math.round(DEFAULT_CAP_SHARE * 100)}% of the free amount). Leave blank for the default.
      </Text>
      {GOOGLE_SKU_IDS.map((sku) => (
        <View key={sku} style={styles.row}>
          <Text style={[styles.label, { flex: 1 }]}>{GOOGLE_SKUS[sku].label}</Text>
          <TextInput
            defaultValue={state.settings.caps[sku] !== undefined ? String(state.settings.caps[sku]) : ''}
            onEndEditing={(e) => setCap(sku, e.nativeEvent.text)}
            placeholder={String(capFor(sku, { preferGoogle: false, caps: {} }))}
            placeholderTextColor={colors.muted}
            keyboardType="number-pad"
            accessibilityLabel={`Monthly limit for ${GOOGLE_SKUS[sku].label}`}
            style={[styles.input, { width: 90, marginBottom: 0, textAlign: 'right' }]}
          />
        </View>
      ))}
      <Text style={styles.small}>
        Free allowances and prices are constants in src/core/googlePlaces.ts (last checked 2026-12-15). Each photo uses one search and one photo request.
      </Text>

      <View style={[styles.row, { marginTop: 14 }]}>
        <View style={{ flex: 1 }}>
          <Text style={styles.label}>Prefer Google photos</Text>
          <Text style={styles.small}>Off: Google only fills places with no free photo, which saves your allowance.</Text>
        </View>
        <Switch value={state.settings.preferGoogle} onValueChange={(v) => void setGoogleSettings({ ...state.settings, preferGoogle: v })} accessibilityLabel="Prefer Google photos" />
      </View>

      <Text style={styles.h}>About Google’s rules</Text>
      <Text style={styles.small}>
        Google doesn’t allow saving its photos, so they are kept in memory for the session only; offline, the free photos saved earlier show instead. Every Google photo shows its author and a link to it on Google Maps.
      </Text>

      <Pressable onPress={() => setSteps((v) => !v)} accessibilityRole="button"><Text style={styles.h}>{steps ? '▾' : '▸'} How to get a key (7 steps)</Text></Pressable>
      {steps
        ? KEY_STEPS.map((t, i) => (
            <Text key={i} style={styles.step}>{i + 1}. {t}</Text>
          ))
        : null}
      {steps ? (
        <Pressable onPress={() => Linking.openURL('https://console.cloud.google.com/apis/library/places.googleapis.com')} accessibilityRole="link">
          <Text style={styles.link}>Open Google Cloud console ↗</Text>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, paddingBottom: 48 },
  title: { fontSize: 24, fontWeight: '800', color: colors.text },
  h: { fontSize: 16, fontWeight: '700', color: colors.text, marginTop: 22, marginBottom: 8 },
  sub: { color: colors.muted, fontSize: 13, marginTop: 4 },
  small: { color: colors.muted, fontSize: 12, marginTop: 4 },
  label: { fontSize: 14, fontWeight: '600', color: colors.text },
  row: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, color: colors.text, backgroundColor: '#fff', marginBottom: 8 },
  btn: { backgroundColor: colors.primary, borderRadius: 10, paddingVertical: 12, alignItems: 'center' },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  danger: { borderWidth: 1.5, borderColor: colors.nope, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  dangerText: { color: colors.nope, fontWeight: '700', fontSize: 13 },
  ok: { color: colors.primary, backgroundColor: '#EAF6EF', borderRadius: 8, padding: 8, marginTop: 8, fontSize: 13 },
  err: { color: colors.dangerText, backgroundColor: colors.dangerBg, borderRadius: 8, padding: 8, marginTop: 8, fontSize: 13 },
  step: { color: colors.text, fontSize: 14, marginBottom: 8, lineHeight: 20 },
  link: { color: '#1C5FB8', textDecorationLine: 'underline', fontSize: 14, marginTop: 4 },
});
