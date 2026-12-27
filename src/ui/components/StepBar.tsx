// StepBar (DESIGN §6.1, §7.5): a multi-step flow's buttons. The way on keeps its place in the thumb
// zone from step to step, with Back beside it rather than under it.
import { StyleSheet, View } from 'react-native';

import { spacing } from '../tokens';
import { BottomBar } from './BottomBar';
import { Button } from './Button';

export interface StepBarProps {
  next: { label: string; onPress: () => void; disabled?: boolean };
  /** Left out on the first step. */
  back?: { label: string; onPress: () => void };
}

export function StepBar({ next, back }: StepBarProps) {
  // A longer way back ("Change the weight") shares the row evenly, so it stays on one line.
  const even = (back?.label.length ?? 0) > 8;
  return (
    <BottomBar>
      <View style={styles.row}>
        {back && (
          <View style={even ? styles.even : styles.back}>
            <Button label={back.label} variant="secondary" onPress={back.onPress} />
          </View>
        )}
        <View style={even ? styles.even : styles.next}>
          <Button label={next.label} disabled={next.disabled} onPress={next.onPress} />
        </View>
      </View>
    </BottomBar>
  );
}

const styles = StyleSheet.create({
  // Wraps at large text sizes, with the way on kept lowest.
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  back: { flexGrow: 1, flexBasis: 88 },
  even: { flexGrow: 1, flexBasis: 150 },
  next: { flexGrow: 3, flexBasis: 200 },
});
