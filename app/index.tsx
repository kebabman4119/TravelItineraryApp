/**
 * Start: choose your display name once, then pick the city you're in to see
 * what travelers are posting there.
 */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { CityPicker } from '../src/components/CityPicker';
import { Icon } from '../src/components/Icon';
import { Text } from '../src/components/Text';
import { colors, radius, space } from '../src/components/theme';
import { Button, Centered, Notice, PageTitle, Screen, SectionTitle, TextField } from '../src/components/ui';
import type { Destination } from '../src/core/types';
import { destinationCatalog, subscribeLiveUpdates } from '../src/data/sources';
import { LIMITS } from '../src/social/feed';
import { useSocial } from '../src/social/SocialContext';

export default function Home() {
  const { ready, me, setName, store, error } = useSocial();
  const [destinations, setDestinations] = useState<Destination[]>([]);
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    let alive = true;
    const refresh = () => destinationCatalog.listDestinations().then((l) => alive && setDestinations(l));
    refresh();
    const off = subscribeLiveUpdates(refresh);
    return () => {
      alive = false;
      off();
    };
  }, []);

  if (!ready) {
    return (
      <Centered>
        <ActivityIndicator color={colors.primary} />
      </Centered>
    );
  }

  const naming = editing || !me.name;
  const open = (id: string) => router.push({ pathname: '/city/[id]', params: { id } });

  return (
    <Screen>
      <PageTitle sub="See what travelers are saying and snapping right now, place by place. Add your own review, photo or heads-up.">
        What's happening where you are
      </PageTitle>

      {error ? <Notice tone="warn">{`${error} Posts stay on this device for now.`}</Notice> : null}
      {!store.shared ? (
        <Notice tone="info" style={{ marginBottom: space.lg }}>
          Preview mode: posts are saved on this device only. Once the shared feed is switched on, everyone in a city sees each other's posts.
        </Notice>
      ) : null}

      <SectionTitle>You</SectionTitle>
      {naming ? (
        <View style={styles.box}>
          <TextField
            label="Display name others will see"
            value={draft}
            onChangeText={setDraft}
            placeholder="e.g. Sam on the road"
            maxLength={LIMITS.authorName}
            autoCapitalize="words"
            onSubmitEditing={() => draft.trim() && setName(draft).then(() => setEditing(false))}
          />
          <Text style={styles.hint}>No email or phone needed. Don't use your full real name if you'd rather not.</Text>
          <Button
            title="Save name"
            disabled={!draft.trim()}
            onPress={() => setName(draft).then(() => setEditing(false))}
            style={{ marginTop: space.md }}
          />
        </View>
      ) : (
        <View style={[styles.box, styles.row]}>
          <Icon name="user" size={20} color={colors.accent} />
          <Text style={styles.name} numberOfLines={1}>
            Posting as <Text style={{ fontWeight: '700' }}>{me.name}</Text>
          </Text>
          <Button
            title="Change"
            small
            variant="outline"
            onPress={() => {
              setDraft(me.name);
              setEditing(true);
            }}
          />
        </View>
      )}

      <SectionTitle style={{ marginTop: space.xl }}>Which city are you in?</SectionTitle>
      <CityPicker
        destinations={destinations}
        onSelect={open}
        onLoaded={(d) => {
          setDestinations((l) => [...l.filter((x) => x.id !== d.id), d]);
          open(d.id);
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: space.lg },
  row: { flexDirection: 'row', alignItems: 'center' },
  name: { flex: 1, marginHorizontal: space.sm, fontSize: 15, color: colors.text },
  hint: { fontSize: 13, color: colors.muted, marginTop: space.xs },
});
