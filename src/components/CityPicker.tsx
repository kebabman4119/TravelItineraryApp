/**
 * Pick a city: search any city (OpenStreetMap Nominatim), or choose one of the
 * curated sample cities or a city loaded before. Picking a new city loads its
 * places once (Overpass + Wikipedia) and saves them on the device.
 */
import { useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { cityPhoto } from '../data/cityPhotos';
import { Text } from './Text';

import type { Destination } from '../core/types';
import { PREBUILT, prepareLiveCity, searchCities, type CityResult } from '../data/sources';
import { colors, fonts, radius } from './theme';
import { Icon } from './Icon';
import { Notice, focusRing } from './ui';

interface Props {
  destinations: Destination[];
  selectedId?: string;
  onSelect: (id: string) => void;
  /** A live city finished loading (new or refreshed). */
  onLoaded: (d: Destination) => void;
}

export function CityPicker({ destinations, selectedId, onSelect, onLoaded }: Props) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CityResult[]>();
  const [searching, setSearching] = useState(false);
  const [loading, setLoading] = useState<string>();
  const [progress, setProgress] = useState('');
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const lastSearch = useRef(0);
  const [cooling, setCooling] = useState(false);

  const seeds = destinations.filter((d) => d.origin !== 'osm');
  const live = destinations.filter((d) => d.origin === 'osm');

  const search = async () => {
    const q = query.trim();
    // Nominatim allows at most one request per second.
    if (q.length < 2 || searching || loading || Date.now() - lastSearch.current < 1100) return;
    lastSearch.current = Date.now();
    setCooling(true);
    setTimeout(() => setCooling(false), 1100);
    setSearching(true);
    setError(undefined);
    try {
      const r = await searchCities(q);
      setResults(r);
      if (!r.length) setError(`No town or city called "${q}" found. Try adding the country, e.g. "Porto, Portugal".`);
    } catch (e) {
      setResults(undefined);
      setError(`City search isn't reachable right now (${(e as Error).message}). Check your connection, or pick a city below.`);
    } finally {
      setSearching(false);
    }
  };

  const load = async (city: CityResult, force = false) => {
    if (loading) return;
    setLoading(city.id);
    setError(undefined);
    setProgress('Starting…');
    try {
      const b = await prepareLiveCity(city, setProgress, force);
      setNotice(b.notes?.length ? `${b.destination.name} loaded with gaps: ${b.notes.join(' ')}` : undefined);
      setResults(undefined);
      setQuery('');
      onLoaded(b.destination);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(undefined);
    }
  };

  const savedIds = new Set(live.map((d) => d.id));
  const ready = PREBUILT.filter((p) => !savedIds.has(p.city.id));
  const q = query.trim().toLowerCase();
  const matchingReady = q.length >= 2 ? ready.filter((p) => p.city.label.toLowerCase().includes(q)) : [];
  const matchingSeeds = query.trim().length >= 2 ? seeds.filter((d) => d.name.toLowerCase().includes(query.trim().toLowerCase())) : [];

  return (
    <View>
      <View style={styles.searchRow}>
        <Icon name="search" size={18} color={colors.muted} style={styles.searchIcon} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          onSubmitEditing={search}
          placeholder="Search any city, e.g. Porto"
          placeholderTextColor={colors.muted}
          returnKeyType="search"
          autoCorrect={false}
          accessibilityLabel="City name"
          style={styles.input}
        />
        <Pressable
          onPress={search}
          disabled={searching || cooling || !!loading || query.trim().length < 2}
          style={(state) => [styles.searchBtn, (searching || cooling || !!loading || query.trim().length < 2) && { opacity: 0.5 }, focusRing(state)]}
          accessibilityRole="button"
          accessibilityLabel="Search for a city"
        >
          {searching ? <ActivityIndicator color="#fff" /> : <Text style={styles.searchText}>Search</Text>}
        </Pressable>
      </View>
      <Text style={styles.small}>City search by OpenStreetMap Nominatim. Places come from OpenStreetMap and Wikipedia.</Text>

      {loading ? (
        <View style={styles.progress}>
          <ActivityIndicator color={colors.primary} />
          <Text style={styles.progressText}>{progress}</Text>
        </View>
      ) : null}
      {error ? (
        <Notice tone="danger" alert>
          {error}
        </Notice>
      ) : null}
      {notice && !loading ? <Notice tone="warn">{notice}</Notice> : null}

      {!results && !loading && matchingReady.length ? (
        <View style={styles.results}>
          {matchingReady.map((p) => (
            <Pressable key={p.city.id} disabled={!!loading} style={(state) => [styles.result, focusRing(state)]} onPress={() => load(p.city)} accessibilityRole="button" accessibilityLabel={`Load ${p.city.label}`}>
              <Text style={styles.resultName}>{p.city.label}</Text>
              <Text style={styles.resultMeta}>Ready now, works offline</Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      {results && !loading ? (
        <View style={styles.results}>
          {matchingSeeds.map((d) => (
            <Pressable key={d.id} style={(state) => [styles.result, focusRing(state)]} onPress={() => { setResults(undefined); onSelect(d.id); }} accessibilityRole="button">
              <Text style={styles.resultName}>{d.name}, {d.country}</Text>
              <Text style={styles.resultMeta}>Curated sample city</Text>
            </Pressable>
          ))}
          {results.map((r) => (
            <Pressable key={r.id} disabled={!!loading} style={(state) => [styles.result, focusRing(state)]} onPress={() => load(r)} accessibilityRole="button" accessibilityLabel={`Load ${r.label}`}>
              <Text style={styles.resultName}>{r.label}</Text>
              <Text style={styles.resultMeta}>{r.placeType}{live.some((d) => d.id === r.id) ? ' · saved on this device' : PREBUILT.some((p) => p.city.id === r.id) ? ' · ready now, works offline' : ''}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      {live.length ? <Text style={styles.groupLabel}>Your cities</Text> : null}
      {live.map((d) => (
        <CityCard key={d.id} d={d} selected={d.id === selectedId} onPress={() => onSelect(d.id)} tag="Live data" />
      ))}
      {ready.length ? (
        <View style={styles.railHead}>
          <Text style={styles.railTitle}>Ready offline</Text>
          <Text style={styles.railSub}>{ready.length} cities · swipe for more</Text>
        </View>
      ) : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.rail} contentContainerStyle={styles.railContent}>
        {ready.map((p) => (
          <CityTile key={p.city.id} name={p.city.name} label={p.city.label} disabled={!!loading} busy={loading === p.city.id} onPress={() => load(p.city)} />
        ))}
      </ScrollView>
      <Text style={styles.groupLabel}>Curated examples</Text>
      {seeds.map((d) => (
        <CityCard key={d.id} d={d} selected={d.id === selectedId} onPress={() => onSelect(d.id)} tag="Sample data" />
      ))}
    </View>
  );
}

/** A ready city as a photo tile: the city does the selling, not a pill with a pin. */
function CityTile({ name, label, disabled, busy, onPress }: { name: string; label: string; disabled: boolean; busy: boolean; onPress: () => void }) {
  const photo = cityPhoto(name, 500);
  const short = name === 'Greater London' ? 'London' : name;
  return (
    <Pressable
      disabled={disabled}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Load ${label}`}
      style={(state) => [styles.tile, disabled && !busy && { opacity: 0.5 }, state.pressed && { transform: [{ scale: 0.97 }] }, focusRing(state)]}
    >
      {photo ? <Image source={{ uri: photo.uri }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors /> : null}
      <LinearGradient colors={['rgba(0,0,0,0)', 'rgba(20,12,6,0.72)']} locations={[0.4, 1]} style={StyleSheet.absoluteFill} pointerEvents="none" />
      {busy ? <ActivityIndicator color="#fff" style={styles.tileSpin} /> : null}
      <Text style={styles.tileName} numberOfLines={2}>
        {short}
      </Text>
    </Pressable>
  );
}

function CityCard({ d, selected, onPress, tag }: { d: Destination; selected: boolean; onPress: () => void; tag: string }) {
  return (
    <Pressable
      onPress={onPress}
      style={(state) => [styles.city, selected && styles.citySelected, focusRing(state)]}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
    >
      {cityPhoto(d.name, 500) ? (
        <Image source={{ uri: cityPhoto(d.name, 500)!.uri }} style={styles.cityThumb} resizeMode="cover" accessibilityIgnoresInvertColors />
      ) : null}
      <View style={{ flex: 1 }}>
        <Text style={styles.cityName}>
          {d.name}{d.country ? `, ${d.country}` : ''} <Text style={styles.tag}> {tag} </Text>
        </Text>
        <Text style={styles.citySummary} numberOfLines={2}>{d.summary}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  railHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 22, marginBottom: 10 },
  railTitle: { fontFamily: fonts.display, fontSize: 18, color: colors.text },
  railSub: { fontSize: 12, color: colors.muted },
  rail: { marginHorizontal: -16 },
  railContent: { paddingHorizontal: 16, gap: 10 },
  tile: { width: 118, height: 156, borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.primaryDark, justifyContent: 'flex-end' },
  tileName: { color: '#fff', fontFamily: fonts.display, fontSize: 18, lineHeight: 21, paddingHorizontal: 10, paddingBottom: 9 },
  tileSpin: { position: 'absolute', top: 12, right: 12 },
  searchRow: { flexDirection: 'row', alignItems: 'center' },
  searchIcon: { position: 'absolute', left: 14, zIndex: 1 },
  input: { flex: 1, minWidth: 0, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingLeft: 42, paddingRight: 12, paddingVertical: 12, fontSize: 16, fontFamily: fonts.regular, color: colors.text, backgroundColor: colors.card, minHeight: 50 },
  searchBtn: { marginLeft: 8, backgroundColor: colors.primary, borderRadius: radius.md, paddingHorizontal: 16, minHeight: 50, justifyContent: 'center', minWidth: 84, alignItems: 'center' },
  searchText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  small: { color: colors.muted, fontSize: 12, marginTop: 6 },
  progress: { flexDirection: 'row', alignItems: 'center', marginTop: 10, padding: 12, borderRadius: radius.md, backgroundColor: colors.surface },
  progressText: { marginLeft: 8, color: colors.text, fontSize: 13, flex: 1 },
  results: { marginTop: 8, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, overflow: 'hidden' },
  result: { paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border, backgroundColor: colors.card },
  resultName: { fontSize: 15, fontWeight: '600', color: colors.text },
  resultMeta: { fontSize: 12, color: colors.muted, marginTop: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap' },
  chip: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, borderRadius: 999, paddingHorizontal: 14, minHeight: 40, justifyContent: 'center', marginRight: 8, marginBottom: 8 },
  chipText: { color: colors.text, fontSize: 14, fontWeight: '600' },
  groupLabel: { fontSize: 12, fontWeight: '700', color: colors.muted, marginTop: 22, marginBottom: 10, textTransform: 'uppercase', letterSpacing: 1 },
  city: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: radius.lg, backgroundColor: colors.card, marginBottom: 10, borderWidth: 1.5, borderColor: colors.border },
  cityThumb: { width: 64, height: 64, borderRadius: radius.sm },
  citySelected: { borderColor: colors.primary, backgroundColor: colors.selectedBg },
  cityName: { fontSize: 19, fontFamily: fonts.display, color: colors.text },
  tag: { fontSize: 12, fontWeight: '700', color: colors.muted },
  citySummary: { marginTop: 3, color: colors.muted, fontSize: 13 },
});
