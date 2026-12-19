/**
 * The time shown between − and +. Tap it to pick any exact time with the phone's own
 * time picker (a dialog on Android, a wheel on iOS). The web version is TimeValue.web.tsx.
 */
import DateTimePicker, { DateTimePickerAndroid, type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import { Text } from './Text';

import { fromMinutes, toMinutes } from '../core/time';
import { colors, space } from './theme';
import { Button, focusRing } from './ui';

export interface TimeValueProps {
  /** HH:MM */
  value: string;
  /** Called with minutes after midnight. The caller keeps the time in range. */
  onPick: (minutes: number) => void;
  label: string;
  /** Earliest and latest allowed, HH:MM (the web field uses them; phones are kept in range by the caller). */
  min?: string;
  max?: string;
}

const asDate = (hhmm: string) => {
  const d = new Date();
  const m = toMinutes(hhmm);
  d.setHours(Math.floor(m / 60), m % 60, 0, 0);
  return d;
};
const fromDate = (d: Date) => d.getHours() * 60 + d.getMinutes();

export function TimeValue({ value, onPick, label }: TimeValueProps) {
  const [iosOpen, setIosOpen] = useState(false);
  const [draft, setDraft] = useState(() => asDate(value));

  const open = () => {
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: asDate(value),
        mode: 'time',
        is24Hour: true,
        onChange: (e: DateTimePickerEvent, d?: Date) => {
          if (e.type === 'set' && d) onPick(fromDate(d));
        },
      });
    } else {
      setDraft(asDate(value));
      setIosOpen(true);
    }
  };

  return (
    <>
      <Pressable
        onPress={open}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value}. Tap to pick an exact time`}
        style={(state) => [styles.value, state.pressed && { backgroundColor: colors.selectedBg }, focusRing(state)]}
      >
        <Text style={styles.text}>{value}</Text>
      </Pressable>
      {Platform.OS === 'ios' ? (
        <Modal visible={iosOpen} transparent animationType="slide" onRequestClose={() => setIosOpen(false)}>
          <Pressable style={styles.backdrop} onPress={() => setIosOpen(false)} accessibilityLabel="Close" />
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>{label[0].toUpperCase() + label.slice(1)}</Text>
            <DateTimePicker value={draft} mode="time" display="spinner" is24Hour onChange={(_e, d) => d && setDraft(d)} />
            <Button
              title={`Set ${fromMinutes(fromDate(draft))}`}
              onPress={() => {
                onPick(fromDate(draft));
                setIosOpen(false);
              }}
            />
          </View>
        </Modal>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  value: {
    minWidth: 88,
    minHeight: 44,
    marginHorizontal: space.xs,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.sm,
  },
  text: { fontSize: 18, fontWeight: '600', color: colors.text, fontVariant: ['tabular-nums'] },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.3)' },
  sheet: { backgroundColor: colors.bg, padding: space.lg, paddingBottom: space.xxl, borderTopLeftRadius: 16, borderTopRightRadius: 16 },
  sheetTitle: { fontSize: 17, fontWeight: '700', color: colors.text, textAlign: 'center' },
});
