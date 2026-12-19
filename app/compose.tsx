/**
 * New post: a review (stars + words), a snapshot (photo + short take), or a
 * "happening now" heads-up that disappears from the live tab when it ends.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Image, Platform, Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '../src/components/Icon';
import { Segmented } from '../src/components/Segmented';
import { Text } from '../src/components/Text';
import { colors, radius, space } from '../src/components/theme';
import { Button, Notice, Pill, Screen, SectionTitle, TextField, focusRing } from '../src/components/ui';
import type { Attraction } from '../src/core/types';
import { checkPost, endsAtFrom, HAPPENING_HOURS, LIMITS, maxText } from '../src/social/feed';
import { useCityPlaces } from '../src/social/hooks';
import { pickPhoto, type PickedPhoto } from '../src/social/photo';
import { StarInput } from '../src/social/components/Stars';
import { useSocial } from '../src/social/SocialContext';
import type { NewPost, PostKind } from '../src/social/types';

const KINDS: { value: PostKind; label: string }[] = [
  { value: 'review', label: 'Review' },
  { value: 'snap', label: 'Snapshot' },
  { value: 'happening', label: 'Happening now' },
];

const PROMPT: Record<PostKind, string> = {
  review: 'What was it like? What should people know before going?',
  snap: 'Your quick take, in a line or two',
  happening: "What's going on? e.g. free concert in the square, 20 min line, sunset is perfect",
};

/** Simple name match for the place search (accents and case ignored). */
const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function matchPlaces(places: Attraction[], q: string): Attraction[] {
  const n = norm(q.trim());
  if (n.length < 2) return [];
  return places.filter((p) => norm(p.name).includes(n)).sort((a, b) => Number(norm(b.name).startsWith(n)) - Number(norm(a.name).startsWith(n)) || (b.fame ?? 0) - (a.fame ?? 0)).slice(0, 6);
}

export default function Compose() {
  const params = useLocalSearchParams<{ cityId: string; placeId?: string; placeName?: string }>();
  const { me, store } = useSocial();
  const { destination, places } = useCityPlaces(params.cityId);
  const [kind, setKind] = useState<PostKind>('review');
  const [placeId, setPlaceId] = useState<string | undefined>(params.placeId);
  const [customName, setCustomName] = useState<string | undefined>(params.placeName);
  const [query, setQuery] = useState('');
  const [rating, setRating] = useState<number>();
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<PickedPhoto>();
  const [hours, setHours] = useState<number>(3);
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [photoError, setPhotoError] = useState<string>();

  const picked = places.find((p) => p.id === placeId);
  const placeName = picked?.name ?? customName ?? '';
  const matches = useMemo(() => matchPlaces(places, query), [places, query]);
  const max = maxText(kind);

  const choosePhoto = async (source: 'camera' | 'library') => {
    setPhotoError(undefined);
    try {
      const p = await pickPhoto(source);
      if (p) setPhoto(p);
    } catch (e) {
      setPhotoError((e as Error).message);
    }
  };

  const submit = async () => {
    const post: NewPost = {
      cityId: params.cityId,
      placeId: picked?.id,
      placeName,
      kind,
      text: text.trim(),
      rating: kind === 'review' ? rating : undefined,
      photoUri: photo?.uri,
      author: me,
      endsAt: kind === 'happening' ? endsAtFrom(new Date(), hours) : undefined,
    };
    const errs = checkPost(post);
    setProblems(errs);
    if (errs.length) return;
    setBusy(true);
    try {
      await store.add(post, photo ? { base64: photo.base64, mimeType: photo.mimeType } : undefined);
      router.back();
    } catch (e) {
      setProblems([(e as Error).message]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen footer={<Button title={busy ? 'Posting…' : 'Post'} icon="arrow-right" onPress={submit} disabled={busy} />}>
      {!me.name ? <Notice tone="warn">Add a display name on the first screen before posting.</Notice> : null}

      <SectionTitle>What are you posting?</SectionTitle>
      <Segmented options={KINDS} value={kind} onChange={(k) => { setKind(k); setProblems([]); }} />

      <SectionTitle style={{ marginTop: space.xl }}>Where{destination ? ` in ${destination.name}` : ''}?</SectionTitle>
      {placeName ? (
        <View style={styles.pickedPlace}>
          <Icon name="map-pin" size={18} color={colors.primary} />
          <Text style={styles.pickedName} numberOfLines={2}>{placeName}</Text>
          <Button title="Change" small variant="outline" onPress={() => { setPlaceId(undefined); setCustomName(undefined); setQuery(''); }} />
        </View>
      ) : (
        <View>
          <TextField value={query} onChangeText={setQuery} placeholder="Search places, e.g. a museum, café or square" accessibilityLabel="Search places" />
          {matches.map((p) => (
            <Pressable key={p.id} onPress={() => setPlaceId(p.id)} accessibilityRole="button" style={(s) => [styles.result, focusRing(s)]}>
              <Icon name="map-pin" size={16} color={colors.accent} />
              <Text style={styles.resultText} numberOfLines={1}>{p.name}</Text>
            </Pressable>
          ))}
          {query.trim().length >= 2 ? (
            <Pressable onPress={() => setCustomName(query.trim().slice(0, LIMITS.placeName))} accessibilityRole="button" style={(s) => [styles.result, focusRing(s)]}>
              <Icon name="plus" size={16} color={colors.primary} />
              <Text style={[styles.resultText, { color: colors.primary }]} numberOfLines={1}>Use “{query.trim()}”</Text>
            </Pressable>
          ) : null}
        </View>
      )}

      {kind === 'review' ? (
        <>
          <SectionTitle style={{ marginTop: space.xl }}>Your rating</SectionTitle>
          <StarInput value={rating} onChange={setRating} />
        </>
      ) : null}

      <SectionTitle style={{ marginTop: space.xl }}>Photo{kind === 'snap' ? '' : ' (optional)'}</SectionTitle>
      {photo ? (
        <View>
          <Image source={{ uri: photo.uri }} style={styles.preview} accessibilityLabel="Your photo" />
          <Button title="Remove photo" small variant="outline" onPress={() => setPhoto(undefined)} style={{ marginTop: space.sm, alignSelf: 'flex-start' }} />
        </View>
      ) : (
        <View style={styles.row}>
          {Platform.OS !== 'web' ? <Button title="Take photo" variant="soft" onPress={() => choosePhoto('camera')} style={{ flex: 1, marginRight: space.sm }} /> : null}
          <Button title={Platform.OS === 'web' ? 'Add a photo' : 'Choose photo'} variant="soft" onPress={() => choosePhoto('library')} style={{ flex: 1 }} />
        </View>
      )}
      {photoError ? <Notice tone="warn" alert>{photoError}</Notice> : null}

      <SectionTitle style={{ marginTop: space.xl }}>{kind === 'review' ? 'Your review' : kind === 'snap' ? 'Your take (optional)' : "What's happening"}</SectionTitle>
      <TextField
        value={text}
        onChangeText={setText}
        placeholder={PROMPT[kind]}
        multiline
        maxLength={max}
        accessibilityLabel={kind === 'review' ? 'Your review' : 'Your post'}
        style={{ minHeight: kind === 'review' ? 120 : 80, textAlignVertical: 'top' }}
      />
      <Text style={[styles.count, text.length > max * 0.9 && { color: colors.warn }]}>{text.length}/{max}</Text>

      {kind === 'happening' ? (
        <>
          <SectionTitle style={{ marginTop: space.lg }}>Show it as live for</SectionTitle>
          <View style={styles.row}>
            {HAPPENING_HOURS.map((h) => (
              <View key={h} style={{ marginRight: space.sm }}>
                <Pill label={`${h} hour${h > 1 ? 's' : ''}`} on={hours === h} role="radio" onPress={() => setHours(h)} />
              </View>
            ))}
          </View>
        </>
      ) : null}

      {problems.length ? (
        <Notice tone="danger" alert style={{ marginTop: space.lg }}>{problems.join(' ')}</Notice>
      ) : null}

      <Text style={styles.rules}>
        {store.shared ? 'Everyone in the app can see this post. ' : 'Preview mode: this post stays on this device. '}
        Be kind and honest, keep strangers' faces and personal details out of photos, and only post what you saw yourself.
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  pickedPlace: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: space.md },
  pickedName: { flex: 1, marginHorizontal: space.sm, fontWeight: '700', fontSize: 16, color: colors.text },
  result: { flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingHorizontal: space.sm, borderBottomWidth: 1, borderBottomColor: colors.border },
  resultText: { marginLeft: space.sm, fontSize: 15, color: colors.text, flex: 1 },
  preview: { width: '100%', aspectRatio: 4 / 3, borderRadius: radius.md, backgroundColor: colors.surface },
  count: { alignSelf: 'flex-end', fontSize: 12, color: colors.muted, marginTop: 4 },
  rules: { fontSize: 13, color: colors.muted, marginTop: space.xl, lineHeight: 19 },
});
