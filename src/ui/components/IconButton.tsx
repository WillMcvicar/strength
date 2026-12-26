// IconButton (DESIGN §6.4, §7.17): an icon-only control. The target is 48 dp and it always has a
// name; `inset` lets the icon sit on a card's edge while the target keeps its size.
import { Pressable, StyleSheet } from 'react-native';

import { useColors } from '../theme';
import { spacing, touch } from '../tokens';
import { Icon, type IconName } from './Icon';

export interface IconButtonProps {
  icon: IconName;
  /** What a screen reader says, e.g. "More for Back squat". */
  label: string;
  onPress: () => void;
  color?: string;
  size?: number;
  disabled?: boolean;
  inset?: boolean;
}

export function IconButton({
  icon,
  label,
  onPress,
  color,
  size,
  disabled = false,
  inset = false,
}: IconButtonProps) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        inset && styles.inset,
        (pressed || disabled) && { opacity: disabled ? 0.35 : 0.6 },
      ]}
    >
      <Icon name={icon} color={color ?? c.ink} size={size} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minWidth: touch.min,
    minHeight: touch.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inset: { marginVertical: -spacing.cardGap, marginRight: -spacing.cardGap },
});
