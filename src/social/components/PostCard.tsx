/** One post in the feed: who, when, where, the photo, stars, their words, and Helpful / Report / Delete. */
import { memo, useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '../../components/Icon';
import { Text } from '../../components/Text';
import { colors, fonts, radius, shadow, space } from '../../components/theme';
import { ChipButton, focusRing } from '../../components/ui';
import { endsLabel, isLive, KIND_LABEL, timeAgo } from '../feed';
import type { Post } from '../types';
import { Stars } from './Stars';

interface Props {
  post: Post;
  viewerId: string;
  now: Date;
  onHelpful: (p: Post) => void;
  onReport: (p: Post) => void;
  onDelete: (p: Post) => void;
  /** Open the place's page. Left out on that page itself. */
  onPlace?: (p: Post) => void;
}

function Avatar({ name }: { name: string }) {
  const hue = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
  return (
    <View style={[styles.avatar, { backgroundColor: `hsl(${hue}, 38%, 40%)` }]}>
      <Text style={styles.avatarText}>{(name.trim()[0] ?? '?').toUpperCase()}</Text>
    </View>
  );
}

function PostCardImpl({ post, viewerId, now, onHelpful, onReport, onDelete, onPlace }: Props) {
  const [confirm, setConfirm] = useState<'report' | 'delete'>();
  const mine = post.author.id === viewerId;
  const helped = post.helpfulBy.includes(viewerId);
  const live = isLive(post, now);
  const count = post.helpfulBy.length;

  return (
    <View style={styles.card} accessibilityLabel={`${KIND_LABEL[post.kind]} by ${post.author.name} about ${post.placeName}`}>
      <View style={styles.head}>
        <Avatar name={post.author.name} />
        <View style={{ flex: 1, marginLeft: space.sm }}>
          <Text style={styles.author} numberOfLines={1}>
            {post.author.name}
            {mine ? <Text style={styles.you}> (you)</Text> : null}
          </Text>
          <Text style={styles.meta}>{timeAgo(post.createdAt, now)}</Text>
        </View>
        <View style={[styles.badge, post.kind === 'happening' && (live ? styles.badgeLive : styles.badgeOver)]}>
          <Icon
            name={post.kind === 'review' ? 'star' : post.kind === 'snap' ? 'camera' : 'zap'}
            size={13}
            color={post.kind === 'happening' && live ? colors.primaryText : colors.accent}
            style={{ marginRight: 4 }}
          />
          <Text style={[styles.badgeText, post.kind === 'happening' && live && { color: colors.primaryText }]}>
            {post.kind === 'happening' && !live ? 'Was happening' : KIND_LABEL[post.kind]}
          </Text>
        </View>
      </View>

      <Pressable
        disabled={!onPlace}
        onPress={() => onPlace?.(post)}
        accessibilityRole={onPlace ? 'link' : undefined}
        accessibilityLabel={onPlace ? `See all posts about ${post.placeName}` : undefined}
        style={(s) => [styles.placeRow, focusRing(s)]}
      >
        <Icon name="map-pin" size={15} color={colors.primary} style={{ marginRight: 4 }} />
        <Text style={[styles.place, onPlace && { textDecorationLine: 'underline' }]} numberOfLines={1}>
          {post.placeName}
        </Text>
      </Pressable>

      {post.photoUri ? (
        <Image source={{ uri: post.photoUri }} style={styles.photo} resizeMode="cover" accessibilityLabel={`Photo of ${post.placeName} by ${post.author.name}`} />
      ) : null}

      {post.kind === 'review' && post.rating ? (
        <View style={{ marginTop: space.sm }}>
          <Stars value={post.rating} />
        </View>
      ) : null}
      {post.text ? <Text style={styles.body}>{post.text}</Text> : null}
      {post.kind === 'happening' && post.endsAt ? (
        <Text style={[styles.meta, { marginTop: space.xs, color: live ? colors.primary : colors.muted }]}>{endsLabel(post.endsAt, now)}</Text>
      ) : null}

      {confirm ? (
        <View style={styles.confirm} accessibilityRole="alert">
          <Text style={styles.confirmText}>
            {confirm === 'delete' ? 'Delete your post for good?' : "Report this post? It will be hidden for you, and for everyone once a few people report it."}
          </Text>
          <View style={styles.actions}>
            <ChipButton
              label={confirm === 'delete' ? 'Delete' : 'Report'}
              danger
              onPress={() => {
                setConfirm(undefined);
                if (confirm === 'delete') onDelete(post);
                else onReport(post);
              }}
            />
            <View style={{ width: space.sm }} />
            <ChipButton label="Cancel" onPress={() => setConfirm(undefined)} />
          </View>
        </View>
      ) : (
        <View style={styles.actions}>
          <Pressable
            onPress={() => onHelpful(post)}
            disabled={mine}
            accessibilityRole="button"
            accessibilityState={{ selected: helped, disabled: mine }}
            accessibilityLabel={`Helpful, ${count} ${count === 1 ? 'person' : 'people'}`}
            style={(s) => [styles.action, helped && styles.actionOn, focusRing(s)]}
          >
            <Icon name="thumbs-up" size={16} color={helped ? colors.primaryText : colors.accent} fill={helped ? colors.primaryText : undefined} />
            <Text style={[styles.actionText, helped && { color: colors.primaryText }]}>Helpful{count ? ` · ${count}` : ''}</Text>
          </Pressable>
          <View style={{ flex: 1 }} />
          {mine ? (
            <Pressable onPress={() => setConfirm('delete')} accessibilityRole="button" accessibilityLabel="Delete post" style={(s) => [styles.ghost, focusRing(s)]}>
              <Icon name="trash-2" size={16} color={colors.muted} />
              <Text style={styles.ghostText}>Delete</Text>
            </Pressable>
          ) : (
            <Pressable onPress={() => setConfirm('report')} accessibilityRole="button" accessibilityLabel="Report post" style={(s) => [styles.ghost, focusRing(s)]}>
              <Icon name="flag" size={16} color={colors.muted} />
              <Text style={styles.ghostText}>Report</Text>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

export const PostCard = memo(PostCardImpl);

const styles = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: space.lg, marginBottom: space.md, borderWidth: 1, borderColor: colors.border, ...shadow.card },
  head: { flexDirection: 'row', alignItems: 'center' },
  avatar: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  author: { fontWeight: '700', fontSize: 15, color: colors.text },
  you: { fontWeight: '400', color: colors.muted },
  meta: { fontSize: 13, color: colors.muted },
  badge: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.accentSoft, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 },
  badgeLive: { backgroundColor: colors.primary },
  badgeOver: { backgroundColor: colors.surface },
  badgeText: { fontSize: 12, fontWeight: '600', color: colors.accent },
  placeRow: { flexDirection: 'row', alignItems: 'center', marginTop: space.md, alignSelf: 'flex-start', minHeight: 28 },
  place: { fontFamily: fonts.display, fontSize: 18, color: colors.text, flexShrink: 1 },
  photo: { width: '100%', aspectRatio: 4 / 3, borderRadius: radius.md, marginTop: space.sm, backgroundColor: colors.surface },
  body: { fontSize: 15, lineHeight: 22, color: colors.text, marginTop: space.sm },
  actions: { flexDirection: 'row', alignItems: 'center', marginTop: space.md },
  action: { flexDirection: 'row', alignItems: 'center', minHeight: 40, paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border },
  actionOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  actionText: { marginLeft: 6, fontWeight: '600', color: colors.accent, fontSize: 14 },
  ghost: { flexDirection: 'row', alignItems: 'center', minHeight: 40, paddingHorizontal: 10 },
  ghostText: { marginLeft: 5, color: colors.muted, fontSize: 14 },
  confirm: { marginTop: space.md, backgroundColor: colors.surface, borderRadius: radius.md, padding: space.md },
  confirmText: { color: colors.text, fontSize: 14 },
});
