// ReviewItem (DESIGN §7.8, FR-3.8): one skill in a Cycle Review or the Final Review. It shows the
// 1RM and TM the current choice gives, where the suggestion came from, the reference figures, and
// Accept / Keep / ✎ to choose. Choosing is the screen's state; nothing is saved until it confirms.
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { formatLoad, type Unit } from '@/core';
import { chosenKg, reviewTmKg, type ReviewChoice, type ReviewItemView } from '@/features/reviews';

import { useColors } from '../theme';
import { radius, spacing, touch } from '../tokens';
import { useTypography } from '../typography';
import { Icon } from './Icon';

export interface ReviewItemProps {
  item: ReviewItemView;
  unit: Unit;
  choice: ReviewChoice;
  onChoose: (choice: ReviewChoice) => void;
  /** Opens the ✎ sheet. */
  onEdit: () => void;
  disabled?: boolean;
}

/** "110" or "110 kg": the number alone, for "1RM 110 → 115 kg" (§7.8). */
const bare = (kg: number, unit: Unit) => formatLoad(kg, unit).replace(` ${unit}`, '');

export function ReviewItem({ item, unit, choice, onChoose, onEdit, disabled }: ReviewItemProps) {
  const c = useColors();
  const type = useTypography();
  const value = chosenKg(item, choice);
  const changed = value !== item.previousOneRmKg;
  const oneRm = changed
    ? `1RM ${bare(item.previousOneRmKg, unit)} → ${formatLoad(value, unit)}`
    : `1RM ${formatLoad(item.previousOneRmKg, unit)}`;
  const tm = changed
    ? `TM ${bare(reviewTmKg(item, item.previousOneRmKg), unit)} → ${formatLoad(reviewTmKg(item, value), unit)}`
    : `TM ${formatLoad(reviewTmKg(item, value), unit)}`;
  const keep = `Keep ${bare(item.previousOneRmKg, unit)}`;

  return (
    <View
      testID="review-item"
      style={[styles.card, { backgroundColor: c.surface, borderColor: c.line }]}
    >
      <Text accessibilityRole="header" style={[type.title, { color: c.ink }]}>
        {item.name}
      </Text>
      <View style={styles.valueRow}>
        <Text style={[type.title, styles.value, { color: c.ink }]}>{oneRm}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Set a different ${item.name} 1RM`}
          disabled={disabled}
          onPress={onEdit}
          style={styles.edit}
        >
          <Icon name="edit" color={c.plateBlue} size={20} />
        </Pressable>
      </View>
      <Text style={[type.body, { color: c.ink }]}>{tm}</Text>
      <Text style={[type.body, { color: c.inkMuted }]}>{item.source}</Text>
      {item.estimateNote && (
        <Text style={[type.body, { color: c.inkMuted }]}>{item.estimateNote}</Text>
      )}
      <Text style={[type.caption, { color: c.inkMuted }]}>{item.reference}</Text>
      <View style={styles.choices}>
        {item.suggestedOneRmKg !== null && (
          <Choice
            label="Accept"
            spoken={`Accept ${formatLoad(item.suggestedOneRmKg, unit)} for ${item.name}`}
            selected={choice.decision === 'accepted'}
            disabled={disabled}
            onPress={() => onChoose({ decision: 'accepted' })}
          />
        )}
        <Choice
          label={keep}
          spoken={`Keep ${item.name} at ${formatLoad(item.previousOneRmKg, unit)}`}
          selected={choice.decision === 'kept'}
          disabled={disabled}
          onPress={() => onChoose({ decision: 'kept' })}
        />
        {item.suggestedOneRmKg === null && (
          <Choice
            label="Set a value"
            spoken={`Set a ${item.name} 1RM`}
            selected={choice.decision === 'edited'}
            disabled={disabled}
            onPress={onEdit}
          />
        )}
      </View>
    </View>
  );
}

function Choice({
  label,
  spoken,
  selected,
  disabled,
  onPress,
}: {
  label: string;
  spoken: string;
  selected: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const c = useColors();
  const type = useTypography();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken}
      accessibilityState={{ selected, disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.choice,
        {
          backgroundColor: selected ? c.plateBlue : c.surface,
          borderColor: selected ? c.plateBlue : c.line,
        },
      ]}
    >
      <Text style={[type.label, { color: selected ? c.onPlate : c.ink }]}>
        {selected ? `✓ ${label}` : label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.card, padding: spacing.card, gap: spacing.xs },
  valueRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  value: { flexShrink: 1 },
  edit: {
    minWidth: touch.min,
    minHeight: touch.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
  choice: {
    minHeight: touch.min,
    minWidth: touch.min,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderRadius: radius.button,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
