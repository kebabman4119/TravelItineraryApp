import type { IconName } from './Icon';
import { Pill } from './ui';

interface Props {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  disabled?: boolean;
  /** radio: one of a group (the default). checkbox: any number can be on. */
  role?: 'radio' | 'checkbox';
  icon?: IconName;
}

/** A selectable chip. Same look as Pill everywhere, with the right role for screen readers. */
export function Chip({ label, selected, onPress, disabled, role = 'radio', icon }: Props) {
  return <Pill label={label} on={!!selected} onPress={onPress ?? (() => {})} disabled={disabled} role={role} icon={icon} />;
}
