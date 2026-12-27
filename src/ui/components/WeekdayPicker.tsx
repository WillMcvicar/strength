// WeekdayPicker (DESIGN §7.5): the seven days as a row of toggles, one chosen. Days are numbered
// like `cycle_slot.weekday` (0 Sunday), and the row starts on the user's week-start day (FR-12.3).
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { useColors } from '../theme';
import { LARGE_TEXT, radius, spacing, touch } from '../tokens';
import { useTypography } from '../typography';

const SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Below this width (dp) the strip runs into the screen's margin, so each day keeps its 48 dp. */
const SMALL_PHONE = 368;

export interface WeekdayPickerProps {
  /** 0 Sunday … 6 Saturday. */
  value: number;
  onChange: (weekday: number) => void;
  weekStart?: 0 | 1;
  /** Named for screen readers, e.g. "Week A · Full body A". */
  label: string;
}

export function WeekdayPicker({ value, onChange, weekStart = 1, label }: WeekdayPickerProps) {
  const c = useColors();
  const type = useTypography();
  // Seven days fit one row at normal text sizes; larger text gets rows of four.
  const { fontScale, width } = useWindowDimensions();
  const large = fontScale > LARGE_TEXT;
  const days = Array.from({ length: 7 }, (_, i) => (i + weekStart) % 7);

  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={[styles.row, large ? styles.wrap : width < SMALL_PHONE && styles.bleed]}
    >
      {days.map((day, i) => {
        const selected = day === value;
        return (
          <Pressable
            key={day}
            accessibilityRole="radio"
            accessibilityState={{ selected, checked: selected }}
            accessibilityLabel={LONG[day]}
            onPress={() => onChange(day)}
            style={[
              styles.day,
              large
                ? styles.dayLarge
                : [i > 0 && styles.joined, i === 0 && styles.first, i === 6 && styles.last],
              {
                backgroundColor: selected ? c.plateBlue : c.surface,
                borderColor: selected ? c.plateBlue : c.line,
              },
            ]}
          >
            <Text style={[type.label, { color: selected ? c.onPlate : c.ink }]}>{SHORT[day]}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  bleed: { marginHorizontal: -spacing.sm },
  wrap: { flexWrap: 'wrap', gap: spacing.xs },
  day: {
    borderWidth: 1,
    minHeight: touch.min,
    minWidth: touch.min,
    flexGrow: 1,
    flexBasis: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // One strip, sharing the lines between days.
  joined: { marginLeft: -1 },
  first: { borderTopLeftRadius: radius.button, borderBottomLeftRadius: radius.button },
  last: { borderTopRightRadius: radius.button, borderBottomRightRadius: radius.button },
  dayLarge: { borderRadius: radius.button, flexBasis: '22%', maxWidth: '25%' },
});
