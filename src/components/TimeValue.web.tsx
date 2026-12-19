/**
 * Web version of the tappable time: the browser's own time field (type the hours and
 * minutes, or click to open its time list). It keeps your typing until the time is complete
 * and in range, so half-typed hours don't jump around; on leaving the field the
 * caller puts it back in range.
 */
import { useEffect, useState } from 'react';

import { toMinutes } from '../core/time';
import { colors } from './theme';
import type { TimeValueProps } from './TimeValue';

export function TimeValue({ value, onPick, label, min, max }: TimeValueProps) {
  const [text, setText] = useState(value);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setText(value);
  }, [value, focused]);

  const inRange = (t: string) =>
    /^\d{2}:\d{2}$/.test(t) && (!min || toMinutes(t) >= toMinutes(min)) && (!max || toMinutes(t) <= toMinutes(max));

  return (
    <input
      type="time"
      step={60}
      value={text}
      min={min}
      max={max}
      aria-label={`${label}, ${value}`}
      onFocus={() => setFocused(true)}
      onClick={(e) => {
        // Open the browser's time list on a click anywhere in the field (where supported).
        try {
          (e.target as HTMLInputElement & { showPicker?: () => void }).showPicker?.();
        } catch {
          // Some browsers only allow it in certain cases; typing still works.
        }
      }}
      onChange={(e) => {
        const t = e.target.value;
        setText(t);
        if (inRange(t)) onPick(toMinutes(t));
      }}
      onBlur={() => {
        setFocused(false);
        if (/^\d{2}:\d{2}$/.test(text)) onPick(toMinutes(text));
        else setText(value);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
      }}
      style={{
        minWidth: 104,
        minHeight: 44,
        margin: '0 4px',
        boxSizing: 'border-box',
        padding: '0 8px',
        borderRadius: 10,
        border: `1px solid ${colors.border}`,
        background: colors.bg,
        color: colors.text,
        fontSize: 18,
        fontWeight: 600,
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
        fontVariantNumeric: 'tabular-nums',
        textAlign: 'center',
        cursor: 'pointer',
      }}
    />
  );
}

