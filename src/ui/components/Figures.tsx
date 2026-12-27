// Figures (DESIGN §7.7): a finished workout's totals, side by side like a scoreboard, read as one
// phrase.
import { StyleSheet, View } from 'react-native';

import { useColors } from '../theme';
import { radius, spacing } from '../tokens';
import { FigureText } from './FigureText';

export function Figures({ values, spoken }: { values: readonly string[]; spoken: string }) {
  const c = useColors();
  return (
    <View
      accessible
      accessibilityLabel={spoken}
      style={[styles.figures, { backgroundColor: c.surface, borderColor: c.line }]}
    >
      {values.map((value) => (
        <FigureText key={value} text={value} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  figures: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-around',
    gap: spacing.md,
    borderWidth: 1,
    borderRadius: radius.card,
    padding: spacing.card,
  },
});
