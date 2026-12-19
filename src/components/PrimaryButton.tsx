import type { IconName } from './Icon';
import { Button } from './ui';

/** Full-width action button. Thin wrapper over the shared Button. */
export function PrimaryButton({
  title,
  onPress,
  disabled,
  variant = 'solid',
  icon,
}: {
  icon?: IconName;
  title: string;
  onPress: () => void;
  disabled?: boolean;
  variant?: 'solid' | 'outline';
}) {
  return <Button title={title} onPress={onPress} disabled={disabled} variant={variant} icon={icon} />;
}
