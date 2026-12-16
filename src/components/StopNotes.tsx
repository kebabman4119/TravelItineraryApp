/** Notes, links and a checklist for one stop. Saved on the device as you type. */
import { useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { newId, normalizeLink } from '../core/tripExtras';
import { useExtras } from '../state/ExtrasContext';
import { colors } from './theme';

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
      <TextInput
        value={note.text}
        onChangeText={(text) => setNote(attractionId, { ...note, text })}
        placeholder="Notes (tickets, what to try, who to meet…)"
        placeholderTextColor={colors.muted}
        multiline
        accessibilityLabel={`Notes for ${name}`}
        style={[styles.input, { minHeight: 56 }]}
      />

      {note.links.map((url) => (
        <View key={url} style={styles.row}>
          <Pressable onPress={() => Linking.openURL(url)} accessibilityRole="link" style={{ flex: 1 }}>
            <Text style={styles.link} numberOfLines={1}>🔗 {url.replace(/^https?:\/\//, '')}</Text>
          </Pressable>
          <Pressable
            onPress={() => setNote(attractionId, { ...note, links: note.links.filter((l) => l !== url) })}
            accessibilityRole="button"
            accessibilityLabel={`Remove link ${url}`}
          >
            <Text style={styles.x}>✕</Text>
          </Pressable>
        </View>
      ))}
      <View style={styles.row}>
        <TextInput
          value={link}
          onChangeText={(t) => { setLink(t); setLinkError(false); }}
          onSubmitEditing={addLink}
          placeholder="Add a link"
          placeholderTextColor={colors.muted}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          accessibilityLabel={`Add a link for ${name}`}
          style={[styles.input, { flex: 1 }]}
        />
        <Pressable onPress={addLink} accessibilityRole="button" style={styles.add}><Text style={styles.addText}>Add</Text></Pressable>
      </View>
      {linkError ? <Text style={styles.err}>That doesn't look like a web link, e.g. example.com/tickets</Text> : null}

      {note.checklist.map((c) => (
        <View key={c.id} style={styles.row}>
          <Pressable
            onPress={() => setNote(attractionId, { ...note, checklist: note.checklist.map((x) => (x.id === c.id ? { ...x, done: !x.done } : x)) })}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: c.done }}
            style={{ flex: 1 }}
          >
            <Text style={[styles.item, c.done && styles.itemDone]}>{c.done ? '☑' : '☐'} {c.text}</Text>
          </Pressable>
          <Pressable
            onPress={() => setNote(attractionId, { ...note, checklist: note.checklist.filter((x) => x.id !== c.id) })}
            accessibilityRole="button"
            accessibilityLabel={`Remove ${c.text}`}
          >
            <Text style={styles.x}>✕</Text>
          </Pressable>
        </View>
      ))}
      <View style={styles.row}>
        <TextInput
          value={item}
          onChangeText={setItem}
          onSubmitEditing={addItem}
          placeholder="Add a checklist item"
          placeholderTextColor={colors.muted}
          accessibilityLabel={`Add a checklist item for ${name}`}
          style={[styles.input, { flex: 1 }]}
        />
        <Pressable onPress={addItem} accessibilityRole="button" style={styles.add}><Text style={styles.addText}>Add</Text></Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { marginTop: 8, padding: 10, borderRadius: 10, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: 14, color: colors.text, marginBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', marginBottom: 2 },
  link: { color: '#1C5FB8', fontSize: 14, paddingVertical: 6, textDecorationLine: 'underline' },
  item: { color: colors.text, fontSize: 15, paddingVertical: 6 },
  itemDone: { color: colors.muted, textDecorationLine: 'line-through' },
  x: { color: colors.muted, fontSize: 16, paddingHorizontal: 10, paddingVertical: 6 },
  add: { marginLeft: 6, marginBottom: 6, backgroundColor: colors.primary, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 9 },
  addText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  err: { color: colors.dangerText, fontSize: 12, marginBottom: 4 },
});
