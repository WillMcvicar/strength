// Schedule history (FR-4.13, C-3, DESIGN §7.9 section 6): every shift and move, newest first, with
// the day it was made. Only the latest change not yet undone offers Undo, or says why it can't.
// The plan overview shows it for now; Plan Detail takes it over in Slice 12.
import { StyleSheet, Text, View } from 'react-native';

import type { ScheduleHistoryRow } from '@/features/schedule';
import { formatDay, localDayOf, spokenDay } from '@/ui/format';
import { useColors } from '@/ui/theme';
import { radius, spacing } from '@/ui/tokens';
import { useTypography } from '@/ui/typography';

import { Button } from './Button';

export interface ScheduleHistoryProps {
  rows: ScheduleHistoryRow[];
  onUndo: (changeId: string) => void;
  busy?: boolean;
  /** Why the last Undo failed, in plain words. */
  error?: string | null;
}

export function ScheduleHistory({
  rows,
  onUndo,
  busy = false,
  error = null,
}: ScheduleHistoryProps) {
  const c = useColors();
  const type = useTypography();
  return (
    <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.line }]}>
      <Text accessibilityRole="header" style={[type.title, { color: c.ink }]}>
        Schedule history
      </Text>
      {rows.length === 0 ? (
        <Text style={[type.body, { color: c.inkMuted }]}>
          No changes yet. Moves and shifts are listed here, and the latest can be undone.
        </Text>
      ) : null}
      {rows.map((row, i) => {
        const day = localDayOf(row.createdAt);
        return (
          <View
            key={row.id}
            testID="schedule-change"
            style={[styles.row, i > 0 && { borderTopWidth: 1, borderTopColor: c.line }]}
          >
            <View
              accessible
              accessibilityLabel={`${row.summary}, changed ${spokenDay(day)}${row.undone ? ', undone' : ''}`}
            >
              <Text style={[type.body, { color: row.undone ? c.inkMuted : c.ink }]}>
                {row.summary}
              </Text>
              <Text style={[type.caption, { color: c.inkMuted }]}>
                {formatDay(day)}
                {row.undone ? ' · Undone' : ''}
              </Text>
            </View>
            {row.undo?.available ? (
              <Button
                label="Undo"
                variant="secondary"
                accessibilityLabel={`Undo: ${row.summary}`}
                disabled={busy}
                onPress={() => onUndo(row.id)}
              />
            ) : null}
            {row.undo && !row.undo.available ? (
              <Text style={[type.caption, { color: c.inkMuted }]}>{row.undo.why}</Text>
            ) : null}
          </View>
        );
      })}
      {error ? (
        <Text accessibilityRole="alert" style={[type.body, { color: c.ink }]}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.card, padding: spacing.md, gap: spacing.sm },
  row: { gap: spacing.xs, paddingTop: spacing.sm },
});
