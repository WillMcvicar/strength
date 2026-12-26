// ChipGrid: number chips in even rows of five, for the RPE and effort pickers (DESIGN §7.6), so a
// row never ends in one stretched or orphaned chip.
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useColors } from '../theme';
import { radius, spacing, touch } from '../tokens';
import { useTypography } from '../typography';

export interface Chip {
  key: string;
  label: string;
  spoken: string;
  onPress: () => void;
  /** Filled: the picked value, or the target to accept. */
  checked?: boolean;
  /** A way out rather than a value, such as "Skip". */
  plain?: boolean;
}

export function ChipGrid({ chips, label }: { chips: readonly Chip[]; label?: string }) {
  const c = useColors();
  const type = useTypography();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.grid}>
      {chips.map(({ key, label, spoken, onPress, checked = false, plain = false }) => (
        <Pressable
          key={key}
          accessibilityRole={plain ? 'button' : 'radio'}
          accessibilityLabel={spoken}
          accessibilityState={plain ? undefined : { checked }}
          onPress={onPress}
          style={[
            styles.chip,
            {
              backgroundColor: checked ? c.plateBlue : c.surface,
              borderColor: checked ? c.plateBlue : plain ? 'transparent' : c.line,
            },
          ]}
        >
          <Text
            style={[
              type.label,
              styles.text,
              { color: checked ? c.onPlate : plain ? c.plateBlue : c.ink },
            ]}
          >
            {label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  chip: {
    // Five to a row with the gaps between them; a short last row keeps the same widths.
    flexBasis: '18%',
    flexGrow: 1,
    maxWidth: '19%',
    minWidth: touch.min,
    minHeight: touch.min,
    borderWidth: 1,
    borderRadius: radius.button,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { fontSize: 16, fontVariant: ['tabular-nums'] },
});
