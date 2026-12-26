// RpePicker (DESIGN §6.5, §7.6; FR-9.2a): nine chips, RPE 6–10 in half steps, shown inline once a
// set is ticked. The target is pre-highlighted, so logging it is one tap. On main lifts and top
// sets the RPE is required and there is no Skip; elsewhere "Skip" dismisses the picker.
import { StyleSheet, Text, View } from 'react-native';

import { useColors } from '../theme';
import { spacing } from '../tokens';
import { useTypography } from '../typography';
import { ChipGrid } from './ChipGrid';

export const RPE_VALUES = [6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10] as const;

export interface RpePickerProps {
  /** Pre-highlighted: the set's target RPE, if it has one. */
  target: number | null;
  required: boolean;
  onPick: (rpe: number) => void;
  /** Only offered when the RPE is optional. */
  onSkip?: () => void;
}

export function RpePicker({ target, required, onPick, onSkip }: RpePickerProps) {
  const c = useColors();
  const type = useTypography();
  return (
    <View style={styles.picker}>
      <Text style={[type.label, { color: c.inkMuted }]}>
        {required ? 'How hard was that? Pick an RPE to finish the set' : 'How hard was that? (RPE)'}
      </Text>
      <ChipGrid
        chips={[
          ...RPE_VALUES.map((rpe) => ({
            key: String(rpe),
            label: String(rpe),
            spoken: rpe === target ? `RPE ${rpe}, your target` : `RPE ${rpe}`,
            checked: rpe === target,
            onPress: () => onPick(rpe),
          })),
          ...(!required && onSkip
            ? [{ key: 'skip', label: 'Skip', spoken: 'Skip RPE', plain: true, onPress: onSkip }]
            : []),
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  picker: { gap: spacing.sm, paddingVertical: spacing.sm },
});
