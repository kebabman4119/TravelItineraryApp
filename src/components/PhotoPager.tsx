/**
 * A card's photos, one at a time: tap the right side for the next photo and the
 * left side for the previous one (swiping stays for like / skip). Each photo
 * credits its author and links to its page. A Google photo is fetched only when
 * it is shown, so paging costs at most one metered request per photo viewed.
 */
import { useEffect, useState } from 'react';
import { Image, Linking, Pressable, StyleSheet, View } from 'react-native';

import type { Category } from '../core/types';
import { useGoogleShot, type Slide } from '../state/useGooglePhoto';
import { PlaceArt } from './PlaceArt';
import { Text } from './Text';

interface Props {
  id: string;
  name: string;
  category: Category;
  slides: Slide[];
}

interface Credit {
  text: string;
  url?: string;
  a11y: string;
}

export function PhotoPager({ id, name, category, slides }: Props) {
  const [index, setIndex] = useState(0);
  useEffect(() => setIndex(0), [id]);
  const i = Math.min(index, Math.max(0, slides.length - 1));
  const slide = slides[i] as Slide | undefined;
  const shot = useGoogleShot(slide?.kind === 'google' ? slide.photo : undefined);

  let uri: string | undefined;
  let credit: Credit | undefined;
  if (slide?.kind === 'free') {
    uri = slide.photo.url;
    const text = slide.photo.credit || 'Image via Wikimedia Commons';
    credit = { text, url: slide.photo.page || undefined, a11y: `${text}. Opens the page with the author and license.` };
  } else if (slide?.kind === 'google' && shot) {
    uri = shot.uri;
    credit = { text: `Photo: ${shot.authorName} · ${shot.credit}`, url: shot.authorUri ?? shot.mapsUri, a11y: `Photo by ${shot.authorName} on ${shot.credit}. Opens it on Google Maps.` };
  } else if (!slide) {
    credit = { text: 'Illustration · no photo yet', a11y: 'Illustration. No photo of this place yet.' };
  }
  const loading = slide?.kind === 'google' && shot === undefined;
  const many = slides.length > 1;
  const go = (step: number) => setIndex((n) => (Math.min(n, slides.length - 1) + step + slides.length) % slides.length);

  return (
    <>
      {uri ? (
        <Image key={uri} source={{ uri }} style={styles.fill} resizeMode="cover" accessibilityLabel={`Photo ${i + 1} of ${slides.length}: ${name}`} />
      ) : loading ? null : (
        <PlaceArt id={id} category={category} label={false} />
      )}
      {many ? (
        <>
          <Pressable style={[styles.zone, styles.left]} onPress={() => go(-1)} accessibilityRole="button" accessibilityLabel={`Previous photo of ${name}`} />
          <Pressable style={[styles.zone, styles.right]} onPress={() => go(1)} accessibilityRole="button" accessibilityLabel={`Next photo of ${name} (${i + 1} of ${slides.length})`} />
          <View style={styles.bars} pointerEvents="none">
            {slides.map((s, n) => (
              <View key={n} style={[styles.bar, n === i && styles.barOn]} />
            ))}
          </View>
        </>
      ) : null}
      {credit ? (
        <Pressable
          style={styles.creditBtn}
          hitSlop={8}
          disabled={!credit.url}
          onPress={() => credit.url && Linking.openURL(credit.url)}
          accessibilityRole={credit.url ? 'link' : 'text'}
          accessibilityLabel={credit.a11y}
        >
          <Text style={styles.credit} numberOfLines={1}>
            {credit.text}
            {credit.url ? ' ↗' : ''}
          </Text>
        </Pressable>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  zone: { position: 'absolute', top: 0, bottom: 70, width: '35%' },
  left: { left: 0 },
  right: { right: 0 },
  bars: { position: 'absolute', top: 6, left: 10, right: 10, flexDirection: 'row', gap: 4 },
  bar: { flex: 1, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.4)' },
  barOn: { backgroundColor: '#fff' },
  creditBtn: { position: 'absolute', right: 10, top: 16, maxWidth: '55%' },
  credit: { fontSize: 11, color: '#fff', backgroundColor: 'rgba(0,0,0,.5)', paddingHorizontal: 7, paddingVertical: 3, borderRadius: 999 },
});
