// MultiChoices (DESIGN §7.13): chips where any number are picked, such as a skill's secondary
// muscles. Each chip is a checkbox; a picked one is filled and ticked, so colour never carries it.
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useColors } from '../theme';
import { radius, spacing, touch } from '../tokens';
import { useTypography } from '../typography';
import type { ChoiceOption } from './Choices';

export interface MultiChoicesProps<T extends string> {
  /** Names the group for screen readers, e.g. "Secondary muscles". */
  label: string;
  options: readonly ChoiceOption<T>[];
  values: readonly T[];
  onChange: (values: T[]) => void;
  disabled?: boolean;
}

export function MultiChoices<T extends string>({
  label,
  options,
  values,
  onChange,
  disabled = false,
}: MultiChoicesProps<T>) {
  const c = useColors();
  const type = useTypography();
  return (
    <View accessibilityLabel={label} style={styles.row}>
      {options.map((o) => {
        const checked = values.includes(o.value);
        return (
          <Pressable
            key={o.value}
            accessibilityRole="checkbox"
            accessibilityLabel={o.label}
            accessibilityState={{ checked, disabled }}
            disabled={disabled}
            onPress={() =>
              onChange(checked ? values.filter((v) => v !== o.value) : [...values, o.value])
            }
            style={[
              styles.chip,
              {
                backgroundColor: checked ? c.plateBlue : c.surface,
                borderColor: checked ? c.plateBlue : c.line,
              },
              disabled && styles.off,
            ]}
          >
            <Text style={[type.label, { color: checked ? c.onPlate : c.ink }]}>
              {checked ? '✓ ' : ''}
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  chip: {
    minHeight: touch.min,
    minWidth: touch.min,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderRadius: radius.chip,
    alignItems: 'center',
    justifyContent: 'center',
  },
  off: { opacity: 0.5 },
});
