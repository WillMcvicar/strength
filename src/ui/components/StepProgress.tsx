// StepProgress (DESIGN §7.5): where a multi-step flow is, as a bar per step under "Step 2 of 3 ·
// Training days". The text says it all, so the bars are decoration.
import { StyleSheet, Text, View } from 'react-native';

import { useColors } from '../theme';
import { radius, spacing } from '../tokens';
import { useTypography } from '../typography';

export interface StepProgressProps {
  /** 0-based. */
  step: number;
  total: number;
  name?: string;
}

export function StepProgress({ step, total, name }: StepProgressProps) {
  const c = useColors();
  const type = useTypography();
  return (
    <View style={styles.progress}>
      <Text accessibilityLiveRegion="polite" style={[type.label, { color: c.inkMuted }]}>
        Step {step + 1} of {total}
        {name ? ` · ${name}` : ''}
      </Text>
      <View style={styles.bars}>
        {Array.from({ length: total }, (_, i) => (
          <View
            key={i}
            style={[styles.bar, { backgroundColor: i <= step ? c.plateBlue : c.line }]}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  progress: { gap: spacing.sm },
  bars: { flexDirection: 'row', gap: spacing.xs },
  bar: { flex: 1, height: 4, borderRadius: radius.chip },
});
