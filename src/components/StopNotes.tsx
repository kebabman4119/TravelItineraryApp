/** Notes, links and a checklist for one stop. Saved on the device as you type. */
import { useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { Text } from './Text';

import { newId, normalizeLink } from '../core/tripExtras';
import { useExtras } from '../state/ExtrasContext';
import { colors } from './theme';
import { Button, IconButton, TextField, focusRing } from './ui';

export function StopNotes({ attractionId, name }: { attractionId: string; name: string }) {
  const { noteFor, setNote } = useExtras();
  const note = noteFor(attractionId);
  const [link, setLink] = useState('');
  const [item, setItem] = useState('');
  const [linkError, setLinkError] = useState(false);

  const addLink = () => {
    if (!link.trim()) return;
    const url = normalizeLink(link);
    if (!url) return setLinkError(true);
    setLinkError(false);
    if (!note.links.includes(url)) setNote(attractionId, { ...note, links: [...note.links, url] });
    setLink('');
  };
  const addItem = () => {
    const text = item.trim();
    if (!text) return;
    setNote(attractionId, { ...note, checklist: [...note.checklist, { id: newId('c'), text, done: false }] });
    setItem('');
  };

  return (
    <View style={styles.box}>
      <TextField
        value={note.text}
        onChangeText={(text) => setNote(attractionId, { ...note, text })}
        placeholder="Notes (tickets, what to try, who to meet…)"
        multiline
        accessibilityLabel={`Notes for ${name}`}
        style={{ minHeight: 56 }}
      />

      {note.links.map((url) => (
        <View key={url} style={styles.row}>
          <Pressable onPress={() => Linking.openURL(url)} accessibilityRole="link" style={(state) => [{ flex: 1, minHeight: 44, justifyContent: 'center' }, focusRing(state)]}>
            <Text style={styles.link} numberOfLines={1}>{url.replace(/^https?:\/\//, '')}</Text>
          </Pressable>
          <IconButton label={`Remove link ${url}`} icon="x" onPress={() => setNote(attractionId, { ...note, links: note.links.filter((l) => l !== url) })} />
        </View>
      ))}
      <View style={styles.row}>
        <TextField
          value={link}
          onChangeText={(t) => { setLink(t); setLinkError(false); }}
          onSubmitEditing={addLink}
          placeholder="Add a link"
            autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          accessibilityLabel={`Add a link for ${name}`}
          style={{ flex: 1 }}
        />
        <Button title="Add" small onPress={addLink} style={styles.add} />
      </View>
      {linkError ? <Text style={styles.err}>That doesn't look like a web link, e.g. example.com/tickets</Text> : null}

      {note.checklist.map((c) => (
        <View key={c.id} style={styles.row}>
          <Pressable
            onPress={() => setNote(attractionId, { ...note, checklist: note.checklist.map((x) => (x.id === c.id ? { ...x, done: !x.done } : x)) })}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: c.done }}
            style={(state) => [{ flex: 1, minHeight: 44, justifyContent: 'center' }, focusRing(state)]}
          >
            <Text style={[styles.item, c.done && styles.itemDone]}>{c.done ? '☑' : '☐'} {c.text}</Text>
          </Pressable>
          <IconButton label={`Remove ${c.text}`} icon="x" onPress={() => setNote(attractionId, { ...note, checklist: note.checklist.filter((x) => x.id !== c.id) })} />
        </View>
      ))}
      <View style={styles.row}>
        <TextField
          value={item}
          onChangeText={setItem}
          onSubmitEditing={addItem}
          placeholder="Add a checklist item"
            accessibilityLabel={`Add a checklist item for ${name}`}
          style={{ flex: 1 }}
        />
        <Button title="Add" small onPress={addItem} style={styles.add} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { marginTop: 8, padding: 10, borderRadius: 10, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border },
  row: { flexDirection: 'row', alignItems: 'center', marginBottom: 2 },
  link: { color: colors.link, fontSize: 14, textDecorationLine: 'underline' },
  item: { color: colors.text, fontSize: 15 },
  itemDone: { color: colors.muted, textDecorationLine: 'line-through' },
  add: { marginLeft: 6, marginBottom: 8 },
  err: { color: colors.dangerText, fontSize: 13, marginBottom: 4 },
});
