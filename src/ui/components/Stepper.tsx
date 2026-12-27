// Stepper (DESIGN §7.10): a labelled value with − and + buttons, for the builder's counts, reps,
// percentages and RPEs. Each button is a 48 dp target named for what it does; the value is
// announced as it changes.
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useColors } from '../theme';
import { radius, spacing, touch } from '../tokens';
import { useTypography } from '../typography';
import { Icon } from './Icon';

export interface StepperProps {
  label: string;
  /** The value as shown, e.g. "5", "80%", "2:30". */
  value: string;
  onDecrease: () => void;
  onIncrease: () => void;
  canDecrease?: boolean;
  canIncrease?: boolean;
  disabled?: boolean;
  /** An InfoTip shown beside the label. */
  info?: ReactNode;
}

export function Stepper({
  label,
  value,
  onDecrease,
  onIncrease,
  canDecrease = true,
  canIncrease = true,
  disabled = false,
  info,
}: StepperProps) {
  const c = useColors();
  const type = useTypography();
  const button = (
    icon: 'minus' | 'plus',
    spoken: string,
    enabled: boolean,
    onPress: () => void,
  ) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${spoken} ${label.charAt(0).toLowerCase()}${label.slice(1)}`}
      accessibilityState={{ disabled: disabled || !enabled }}
      disabled={disabled || !enabled}
      onPress={onPress}
      style={[
        styles.button,
        { borderColor: c.line, backgroundColor: c.surfaceSunk },
        (disabled || !enabled) && styles.off,
      ]}
    >
      <Icon name={icon} color={c.ink} />
    </Pressable>
  );
  return (
    <View style={styles.row}>
      <View style={styles.label}>
        <Text style={[type.body, styles.name, { color: c.ink }]}>{label}</Text>
        {info}
      </View>
      <View style={styles.control}>
        {button('minus', 'Decrease', canDecrease, onDecrease)}
        <Text
          accessibilityLabel={`${label}: ${value}`}
          accessibilityLiveRegion="polite"
          style={[type.title, styles.value, { color: disabled ? c.inkMuted : c.ink }]}
        >
          {value}
        </Text>
        {button('plus', 'Increase', canIncrease, onIncrease)}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  // The buttons stay together when a long label takes the line above.
  control: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginLeft: 'auto' },
  label: { flexDirection: 'row', alignItems: 'center', flexGrow: 1, flexShrink: 1, minWidth: 96 },
  name: { flexShrink: 1 },
  value: { minWidth: 64, textAlign: 'center' },
  button: {
    minWidth: touch.min,
    minHeight: touch.min,
    borderWidth: 1,
    borderRadius: radius.button,
    alignItems: 'center',
    justifyContent: 'center',
  },
  off: { opacity: 0.4 },
});
