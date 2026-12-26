// The builder's Schedule (DESIGN §7.10; FR-2.5, FR-2.6, C-5, D-20, D-48): each cycle week's days,
// each with a workout. The same workout can sit on several days. In a draft everything can change;
// once the plan runs, days can be added (from next week) and removed (from today), and a day's
// workout switched, but not moved to another weekday.
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { BuilderTrainingPhaseView } from '@/features/builder';
import type { BlueprintEdit } from '@/features/builderActions';
import type { Outcome } from '@/features/schedule';

import { useColors } from '../theme';
import { radius, spacing, touch } from '../tokens';
import { useTypography } from '../typography';
import { Button } from './Button';
import { Icon } from './Icon';
import { Choices } from './Choices';
import { ConfirmSheet } from './ConfirmSheet';
import { InfoTip } from './InfoTip';
import { MenuSheet } from './MenuSheet';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

type Menu =
  | { kind: 'copy' }
  | { kind: 'weekday'; slotId: string; day: string }
  | { kind: 'workout'; slotId: string; day: string }
  | { kind: 'add_day' }
  | { kind: 'add_workout'; weekday: number }
  | { kind: 'remove'; slotId: string; day: string }
  | null;

export interface ScheduleEditorProps {
  phase: BuilderTrainingPhaseView;
  draft: boolean;
  weekStart: 0 | 1;
  onEdit: (change: BlueprintEdit) => Promise<Outcome<{ createdId: string | null }>>;
  /** Shows why a change was refused. */
  onError: (message: string | null) => void;
}

export function ScheduleEditor({ phase, draft, weekStart, onEdit, onError }: ScheduleEditorProps) {
  const c = useColors();
  const type = useTypography();
  const [weekIndex, setWeekIndex] = useState(1);
  const [menu, setMenu] = useState<Menu>(null);
  const week = phase.cycleWeeks.find((w) => w.index === weekIndex) ?? phase.cycleWeeks[0]!;
  const workouts = phase.workouts;
  const days = Array.from({ length: 7 }, (_, i) => (i + weekStart) % 7);
  const run = (change: BlueprintEdit) =>
    void onEdit(change).then((o) => onError(o.ok ? null : o.message));

  return (
    <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.line }]}>
      <View style={styles.row}>
        <Text accessibilityRole="header" style={[type.title, styles.grow, { color: c.ink }]}>
          Schedule
        </Text>
        {phase.cycleWeeks.length > 1 && (
          <Button label="Copy week" variant="ghost" onPress={() => setMenu({ kind: 'copy' })} />
        )}
      </View>
      {phase.cycleWeeks.length > 1 && (
        <Choices
          label="Cycle week"
          options={phase.cycleWeeks.map((w) => ({ value: w.index, label: w.label }))}
          value={week.index}
          onChange={setWeekIndex}
        />
      )}
      {week.slots.length === 0 && (
        <Text style={[type.body, { color: c.inkMuted }]}>No workouts this week yet.</Text>
      )}
      {week.slots.map((slot) => (
        <View key={slot.id} style={styles.row}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${DAY_NAMES[slot.weekday]}${draft ? ', change day' : ''}`}
            disabled={!draft}
            onPress={() => setMenu({ kind: 'weekday', slotId: slot.id, day: slot.day })}
            style={[styles.day, { borderColor: draft ? c.line : 'transparent' }]}
          >
            <Text style={[type.label, { color: c.ink }]}>{slot.day}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${DAY_NAMES[slot.weekday]}: ${slot.workoutName}. Change workout`}
            onPress={() => setMenu({ kind: 'workout', slotId: slot.id, day: slot.day })}
            style={[
              styles.pick,
              styles.grow,
              { borderColor: c.line, backgroundColor: c.surfaceSunk },
            ]}
          >
            <Text style={[type.body, styles.grow, { color: c.ink }]}>{slot.workoutName}</Text>
            <Text style={[type.body, { color: c.inkMuted }]}>⌄</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Remove ${DAY_NAMES[slot.weekday]} from ${week.label}`}
            onPress={() =>
              draft
                ? run({ kind: 'remove_slot', slotId: slot.id })
                : setMenu({ kind: 'remove', slotId: slot.id, day: DAY_NAMES[slot.weekday]! })
            }
            style={styles.remove}
          >
            <Icon name="close" color={c.inkMuted} size={20} />
          </Pressable>
        </View>
      ))}
      <Button
        label="Add day"
        variant="secondary"
        accessibilityLabel={`Add a day to ${week.label}`}
        disabled={workouts.length === 0}
        onPress={() => setMenu({ kind: 'add_day' })}
      />
      <View style={styles.row}>
        <Text style={[type.body, styles.grow, { color: c.inkMuted }]}>
          {phase.cycleNote.text}
          {phase.cycleNote.partial ? '. The last cycle is cut short.' : ''}
        </Text>
        <InfoTip term="cycle" />
      </View>
      {!draft && (
        <Text style={[type.body, { color: c.inkMuted }]}>
          Added days start next week. Removed days come off from today; workouts you’ve done or
          missed stay.
        </Text>
      )}

      <MenuSheet
        visible={menu?.kind === 'copy'}
        title={`Copy ${week.label} to`}
        actions={phase.cycleWeeks
          .filter((w) => w.index !== week.index)
          .map((w) => ({
            label: `Copy to ${w.label}`,
            onPress: () =>
              run({ kind: 'copy_week', phaseId: phase.id, from: week.index, to: w.index }),
          }))}
        onClose={() => setMenu(null)}
      />
      <MenuSheet
        visible={menu?.kind === 'weekday'}
        title={menu?.kind === 'weekday' ? `Move ${menu.day} to` : ''}
        actions={days.map((d) => ({
          label: DAY_NAMES[d]!,
          onPress: () =>
            menu?.kind === 'weekday' &&
            run({ kind: 'slot_weekday', slotId: menu.slotId, weekday: d }),
        }))}
        onClose={() => setMenu(null)}
      />
      <MenuSheet
        visible={menu?.kind === 'workout'}
        title={menu?.kind === 'workout' ? `Workout on ${menu.day}` : ''}
        actions={workouts.map((w) => ({
          label: w.name,
          onPress: () =>
            menu?.kind === 'workout' &&
            run({ kind: 'slot_workout', slotId: menu.slotId, workoutId: w.id }),
        }))}
        onClose={() => setMenu(null)}
      />
      <MenuSheet
        visible={menu?.kind === 'add_day'}
        title={`Add a day to ${week.label}`}
        actions={days.map((d) => ({
          label: DAY_NAMES[d]!,
          // The menu closes first, so the workout menu opens after it.
          onPress: () => setTimeout(() => setMenu({ kind: 'add_workout', weekday: d }), 0),
        }))}
        onClose={() => setMenu((m) => (m?.kind === 'add_day' ? null : m))}
      />
      <MenuSheet
        visible={menu?.kind === 'add_workout'}
        title={menu?.kind === 'add_workout' ? `Workout on ${DAY_NAMES[menu.weekday]}` : ''}
        actions={workouts.map((w) => ({
          label: w.name,
          onPress: () =>
            menu?.kind === 'add_workout' &&
            run({
              kind: 'add_slot',
              phaseId: phase.id,
              cycleWeekIndex: week.index,
              weekday: menu.weekday,
              workoutId: w.id,
            }),
        }))}
        onClose={() => setMenu(null)}
      />
      <ConfirmSheet
        visible={menu?.kind === 'remove'}
        title={menu?.kind === 'remove' ? `Remove ${menu.day} from ${week.label}?` : ''}
        message="Its workouts from today on come off the plan. Workouts you’ve done or missed stay."
        confirmLabel="Remove day"
        destructive
        onConfirm={() => {
          if (menu?.kind === 'remove') run({ kind: 'remove_slot', slotId: menu.slotId });
          setMenu(null);
        }}
        onCancel={() => setMenu(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.card, padding: spacing.card, gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  grow: { flexGrow: 1, flexShrink: 1 },
  day: {
    minWidth: touch.min,
    minHeight: touch.min,
    borderWidth: 1,
    borderRadius: radius.button,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pick: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: touch.min,
    borderWidth: 1,
    borderRadius: radius.button,
    paddingHorizontal: spacing.md,
  },
  remove: {
    minWidth: touch.min,
    minHeight: touch.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
