// "How hard was it?" (FR-9.7, D-40): the session's effort rating, a whole number from 1 to 10,
// on the session screen and its summary (DESIGN §7.6, §7.7).
import { StyleSheet, Text, View } from 'react-native';

import { useColors } from '../theme';
import { spacing } from '../tokens';
import { useTypography } from '../typography';
import { ChipGrid } from './ChipGrid';

export function EffortPicker({
  value,
  onPick,
}: {
  value: number | null;
  onPick: (rpe: number) => void;
}) {
  const c = useColors();
  const type = useTypography();
  return (
    <View style={styles.picker}>
      <Text style={[type.label, { color: c.inkMuted }]}>How hard was it? (1–10)</Text>
      <ChipGrid
        chips={Array.from({ length: 10 }, (_, i) => i + 1).map((n) => ({
          key: String(n),
          label: String(n),
          spoken: `Effort ${n} of 10`,
          checked: value === n,
          onPress: () => onPick(n),
        }))}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  picker: { gap: spacing.sm },
});
