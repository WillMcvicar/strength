// Choices (DESIGN §7.10): a row of chips where one is picked, such as the load type, the review
// mode or the cycle week. Read as a radio group; the picked chip is filled, and named "selected"
// so colour never carries it alone.
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useColors } from '../theme';
import { radius, spacing, touch } from '../tokens';
import { useTypography } from '../typography';

export interface ChoiceOption<T extends string | number> {
  value: T;
  label: string;
}

export interface ChoicesProps<T extends string | number> {
  /** Names the group for screen readers, e.g. "Load type". */
  label: string;
  options: readonly ChoiceOption<T>[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
}

export function Choices<T extends string | number>({
  label,
  options,
  value,
  onChange,
  disabled = false,
}: ChoicesProps<T>) {
  const c = useColors();
  const type = useTypography();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.row}>
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable
            key={String(o.value)}
            accessibilityRole="radio"
            accessibilityLabel={o.label}
            accessibilityState={{ selected, checked: selected, disabled }}
            disabled={disabled}
            onPress={() => onChange(o.value)}
            style={[
              styles.chip,
              {
                backgroundColor: selected ? c.plateBlue : c.surface,
                borderColor: selected ? c.plateBlue : c.line,
              },
              disabled && styles.off,
            ]}
          >
            <Text style={[type.label, { color: selected ? c.onPlate : c.ink }]}>
              {selected ? '✓ ' : ''}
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
