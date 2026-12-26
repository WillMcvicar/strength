// LinkRow (DESIGN §7.1, §7.14): a full-width row that opens a screen or an entry sheet, with its
// current value on the right where it has one. Read as one button: "Increment in kg, 2.5 kg".
import { Pressable, StyleSheet, Text } from 'react-native';

import { useColors } from '../theme';
import { radius, spacing, touch } from '../tokens';
import { useTypography } from '../typography';

export interface LinkRowProps {
  label: string;
  value?: string;
  onPress: () => void;
}

export function LinkRow({ label, value, onPress }: LinkRowProps) {
  const c = useColors();
  const type = useTypography();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={value === undefined ? label : `${label}, ${value}`}
      onPress={onPress}
      style={[styles.link, { backgroundColor: c.surface, borderColor: c.line }]}
    >
      <Text style={[type.body, styles.grow, { color: c.ink }]}>{label}</Text>
      {value !== undefined && <Text style={[type.body, { color: c.inkMuted }]}>{value}</Text>}
      <Text style={[type.title, { color: c.inkMuted }]}>›</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  link: {
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.card,
    padding: spacing.card,
  },
  grow: { flexGrow: 1, flexShrink: 1 },
});
