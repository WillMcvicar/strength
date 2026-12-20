// Choices (DESIGN §7.10): a row of chips where one is picked, such as the load type, the review
// mode or the cycle week. Read as a radio group; the picked chip is filled, and named "selected"
// so colour never carries it alone.
import { useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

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
  /**
   * One row that scrolls sideways, for long lists such as the muscle filter (§7.13). It opens
   * scrolled to the picked chip, so a preset filter is in view.
   */
  scroll?: boolean;
}

export function Choices<T extends string | number>({
  label,
  options,
  value,
  onChange,
  disabled = false,
  scroll = false,
}: ChoicesProps<T>) {
  const c = useColors();
  const type = useTypography();
  const scroller = useRef<ScrollView>(null);
  // Only the first layout scrolls: after that the row stays where the user leaves it.
  const placed = useRef(false);
  const group = (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={scroll ? styles.line : styles.row}
    >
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
            onLayout={
              scroll && selected
                ? (e) => {
                    if (placed.current) return;
                    placed.current = true;
                    const x = e.nativeEvent.layout.x - spacing.md;
                    if (x > 0) scroller.current?.scrollTo({ x, animated: false });
                  }
                : undefined
            }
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
  if (!scroll) return group;
  return (
    // "handled", or the first tap after typing a search only closes the keyboard.
    <ScrollView
      ref={scroller}
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    >
      {group}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  line: { flexDirection: 'row', gap: spacing.xs },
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
