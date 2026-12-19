/**
 * Google Places photos: paste a key, see how much of the free monthly amount is
 * used, and set when the app should stop calling Google. The key stays on this device.
 */
import { useState } from 'react';
import { Linking, Pressable, StyleSheet, Switch, View } from 'react-native';
import { Text } from '../src/components/Text';

import { MeterBars, useMeter } from '../src/components/GoogleMeter';
import { colors, space, SWITCH_COLORS } from '../src/components/theme';
import { Button, CommitField, Notice, Screen, SectionTitle, TextField, focusRing } from '../src/components/ui';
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
    <Screen>
      <Text style={styles.sub}>
        Optional. Without a key the app uses free photos (Wikipedia and Wikimedia Commons). With a key, Google fills in places that have none. It never goes past the limit you set below.
      </Text>

      <SectionTitle>Usage this month</SectionTitle>
      {state.key ? (
        <>
          <MeterBars rows={rows} />
          <Text style={styles.small}>
            Counted on this device only, by calendar month in Pacific time (when Google’s month rolls over). Google’s own Billing → Reports page is the official number, so check it too if you use the key elsewhere.
          </Text>
          {state.problem ? <Notice tone="danger">{state.problem}</Notice> : null}
          {worst === 'stopped' ? <Notice tone="warn">A limit was reached, so Google photos are paused until next month or until you raise the limit.</Notice> : null}
        </>
      ) : (
        <Text style={styles.sub}>Add a key below to start counting.</Text>
      )}

      <Pressable onPress={() => setSteps((v) => !v)} accessibilityRole="button" accessibilityState={{ expanded: steps }} style={(state) => [{ minHeight: 44, justifyContent: 'center', marginTop: space.lg }, focusRing(state)]}><Text style={[styles.h, { marginTop: 0, marginBottom: 0 }]}>{steps ? '▾' : '▸'} How to get a key (7 steps)</Text></Pressable>
      {steps
        ? KEY_STEPS.map((t, i) => (
            <Text key={i} style={styles.step}>{i + 1}. {t}</Text>
          ))
        : null}
      {steps ? (
        <Pressable onPress={() => Linking.openURL('https://console.cloud.google.com/apis/library/places.googleapis.com')} accessibilityRole="link" style={(state) => [{ minHeight: 44, justifyContent: 'center' }, focusRing(state)]}>
          <Text style={styles.link}>Open Google Cloud console ↗</Text>
        </Pressable>
      ) : null}
      <SectionTitle>API key</SectionTitle>
      {state.key ? (
        <View style={styles.row}>
          <Text style={[styles.sub, { flex: 1, marginTop: 0 }]}>Saved on this device (••••{state.key.slice(-4)}).</Text>
          <Button title="Remove key" small variant="danger" onPress={() => { void setGoogleKey(undefined); setMsg(undefined); }} />
        </View>
      ) : null}
      <TextField
        value={draft}
        onChangeText={setDraft}
        placeholder={state.key ? 'Paste a new key to replace it' : 'Paste your Google API key'}
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry
        accessibilityLabel="Google API key"
      />
      <Button title={busy ? 'Checking…' : 'Check and save key'} onPress={save} disabled={busy || !draft.trim()} />
      {msg ? (
        <Notice tone={msg.ok ? 'success' : 'danger'} alert>
          {msg.text}
        </Notice>
      ) : null}
      <Text style={styles.small}>The check uses a search that Google lists as free. The key is never put in the code or in any log.</Text>

      <SectionTitle>Limits</SectionTitle>
      <Text style={styles.sub}>
        The app stops calling Google at these numbers per month (default {Math.round(DEFAULT_CAP_SHARE * 100)}% of the free amount). Leave blank for the default.
      </Text>
      {GOOGLE_SKU_IDS.map((sku) => (
        <View key={sku} style={styles.row}>
          <Text style={[styles.label, { flex: 1 }]}>{GOOGLE_SKUS[sku].label}</Text>
          <CommitField
            value={state.settings.caps[sku] !== undefined ? String(state.settings.caps[sku]) : ''}
            onCommit={(text) => setCap(sku, text)}
            placeholder={String(capFor(sku, { preferGoogle: false, caps: {} }))}
            keyboardType="number-pad"
            accessibilityLabel={`Monthly limit for ${GOOGLE_SKUS[sku].label}`}
            style={{ width: 96, marginBottom: 0, textAlign: 'right' }}
          />
        </View>
      ))}
      <Text style={styles.small}>
        Free allowances and prices are constants in src/core/googlePlaces.ts (last checked 2026-12-19). A place uses one search, then one photo request and, only when no free description exists, one description request.
      </Text>

      <View style={[styles.row, { marginTop: 14 }]}>
        <View style={{ flex: 1 }}>
          <Text style={styles.label}>Prefer Google photos</Text>
          <Text style={styles.small}>Off: the best free photos of a place come first and Google’s follow in the card’s gallery. A Google photo is only fetched (and counted) when you tap to it.</Text>
        </View>
        <Switch {...SWITCH_COLORS} value={state.settings.preferGoogle} onValueChange={(v) => void setGoogleSettings({ ...state.settings, preferGoogle: v })} accessibilityLabel="Prefer Google photos" />
      </View>

      <View style={[styles.row, { marginTop: 14 }]}>
        <View style={{ flex: 1 }}>
          <Text style={styles.label}>Ratings, reviews and descriptions</Text>
          <Text style={styles.small}>Google Maps stars, what people like (a review summary or a couple of reviews), and Google’s short description for places with none from Wikipedia, Wikivoyage or Wikidata. One request per card on screen.</Text>
        </View>
        <Switch
          value={state.settings.descriptions !== false}
          onValueChange={(v) => void setGoogleSettings({ ...state.settings, descriptions: v })}
          accessibilityLabel="Ratings, reviews and descriptions"
        />
      </View>

      <SectionTitle>About Google’s rules</SectionTitle>
      <Text style={styles.small}>
        Google doesn’t allow saving its photos, ratings, reviews or descriptions, so they are kept in memory for the session only; offline, the free photos saved earlier show instead. Every Google photo shows its author and a link to it on Google Maps.
      </Text>

    </Screen>
  );
}

const styles = StyleSheet.create({
  h: { fontSize: 17, fontWeight: '700', color: colors.text, marginTop: 24, marginBottom: space.sm },
  sub: { color: colors.muted, fontSize: 14, lineHeight: 20, marginTop: 4 },
  small: { color: colors.muted, fontSize: 13, marginTop: 4 },
  label: { fontSize: 14, fontWeight: '600', color: colors.text },
  row: { flexDirection: 'row', alignItems: 'center', marginBottom: space.sm },
  step: { color: colors.text, fontSize: 14, marginBottom: 8, lineHeight: 20 },
  link: { color: colors.link, textDecorationLine: 'underline', fontSize: 14 },
});
