// Missed card (FR-7.6, DESIGN §7.2, C-14): above Today's main card while any workout is missed.
// It leads with the oldest, which its three actions act on; the others are listed below it and
// open Workout detail, which offers the same options.
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { LocalDate } from '@/core';

import { formatDay, spokenDay } from '../format';
import { useColors } from '../theme';
import { radius, spacing, touch } from '../tokens';
import { useTypography } from '../typography';
import { Button } from './Button';
import { Icon } from './Icon';
import { StatusChip } from './StatusChip';

export interface MissedItem {
  workoutId: string;
  name: string;
  date: LocalDate;
}

export interface MissedCardProps {
  /** Oldest first. */
  missed: readonly MissedItem[];
  /** "Do now" is left out while another workout is in progress. */
  canDoNow: boolean;
  busy?: boolean;
  onDoNow: (workoutId: string) => void;
  onMove: (workoutId: string) => void;
  onSkip: (workoutId: string) => void;
  onOpen: (workoutId: string) => void;
}

export function MissedCard({
  missed,
  canDoNow,
  busy = false,
  onDoNow,
  onMove,
  onSkip,
  onOpen,
}: MissedCardProps) {
  const c = useColors();
  const type = useTypography();
  const [first, ...others] = missed;
  if (!first) return null;
  return (
    <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.plateRed }]}>
      <View style={styles.titleRow}>
        <Text
          accessibilityRole="header"
          accessibilityLabel={`You missed ${first.name}, ${spokenDay(first.date)}`}
          style={[type.title, styles.title, { color: c.ink }]}
        >
          You missed {first.name} ({formatDay(first.date)})
        </Text>
        <StatusChip status="missed" />
      </View>
      {others.length > 0 && (
        <View style={styles.others}>
          <Text style={[type.label, { color: c.inkMuted }]}>Also missed</Text>
          {others.map((w) => (
            <Pressable
              key={w.workoutId}
              accessibilityRole="button"
              accessibilityLabel={`${w.name}, ${spokenDay(w.date)}, missed`}
              accessibilityHint="Opens the workout and its options"
              onPress={() => onOpen(w.workoutId)}
              style={[styles.other, { borderColor: c.line }]}
            >
              <Text style={[type.body, { color: c.ink }]}>
                {w.name} · {formatDay(w.date)}
              </Text>
              <Icon name="forward" color={c.inkMuted} size={20} />
            </Pressable>
          ))}
        </View>
      )}
      {canDoNow && (
        <Button
          label="Do now and push the rest back"
          disabled={busy}
          onPress={() => onDoNow(first.workoutId)}
        />
      )}
      <Button
        label="Move this one only"
        variant="secondary"
        disabled={busy}
        onPress={() => onMove(first.workoutId)}
      />
      <Button
        label="Skip"
        accessibilityLabel={`Skip ${first.name}`}
        variant="ghost"
        disabled={busy}
        onPress={() => onSkip(first.workoutId)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.card, padding: spacing.card, gap: spacing.sm },
  titleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  title: { flexGrow: 1, flexShrink: 1 },
  others: { gap: spacing.xs },
  other: {
    minHeight: touch.min,
    borderTopWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
});
