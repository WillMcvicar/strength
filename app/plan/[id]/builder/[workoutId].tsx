import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  withLoadType,
  withoutSet,
  withSetAdded,
  withStraightSets,
  withTopSet,
  withWarmup,
  type SetInput,
} from '@/core';
import { useBuilderActions, type BlueprintEdit } from '@/features/builderActions';
import {
  useWorkoutEditor,
  type EditorExerciseView,
  type WorkoutEditorView,
} from '@/features/workoutEditor';
import { BackHeader } from '@/ui/components/BackHeader';
import { Button } from '@/ui/components/Button';
import { ConfirmSheet } from '@/ui/components/ConfirmSheet';
import { MenuSheet } from '@/ui/components/MenuSheet';
import { NumberSheet } from '@/ui/components/NumberSheet';
import { SetSheet } from '@/ui/components/SetSheet';
import { SkillPicker } from '@/ui/components/SkillPicker';
import { TextSheet } from '@/ui/components/TextSheet';
import { formatClock } from '@/ui/format';
import { useColors } from '@/ui/theme';
import { radius, spacing, touch } from '@/ui/tokens';
import { useTypography } from '@/ui/typography';

// The builder's workout editor (DESIGN §7.10; FR-1.7, FR-2.4, FR-2.6, FR-2.7, FR-2.15, D-19, D-20):
// a workout's exercises in order with their sets, supersets, rest and notes. A workout is edited
// once and used on every day it sits on, so it shows where. Every change saves as it is made.
export default function WorkoutEditorScreen() {
  const { id, workoutId } = useLocalSearchParams<{ id: string; workoutId: string }>();
  const view = useWorkoutEditor(id, workoutId);
  const c = useColors();
  const type = useTypography();
  if (view.status === 'loading') return null;
  if (view.status === 'failed' || !view.workout || view.workout.ended) {
    return (
      <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: c.bg }]}>
        <View style={styles.content}>
          <BackHeader title="Workout" />
          <Text accessibilityRole="alert" style={[type.body, { color: c.ink }]}>
            {view.status === 'failed'
              ? 'Couldn’t load this workout. Close the app and open it again.'
              : view.workout
                ? 'This plan has ended, so it can’t be changed.'
                : 'This workout is no longer part of the plan.'}
          </Text>
        </View>
      </SafeAreaView>
    );
  }
  return <Editor workout={view.workout} />;
}

const isStraight = (s: SetInput) => !s.isWarmup && s.loadType !== 'top_set';

type Sheet =
  | { kind: 'rename' }
  | { kind: 'delete' }
  | { kind: 'picker' }
  | { kind: 'menu'; exerciseId: string }
  | { kind: 'set'; exerciseId: string; index: number | 'group' }
  | { kind: 'rest'; exerciseId: string }
  | { kind: 'notes'; exerciseId: string }
  | { kind: 'remove'; exerciseId: string }
  | null;

function Editor({ workout: w }: { workout: WorkoutEditorView }) {
  const c = useColors();
  const type = useTypography();
  const actions = useBuilderActions(w.planId);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [error, setError] = useState<string | null>(null);
  // "Same for all sets" is how the editor shows the sets; it starts from whether they match.
  const [separate, setSeparate] = useState<Record<string, boolean>>({});
  const close = () => setSheet(null);
  const run = (change: BlueprintEdit) =>
    void actions.edit(change).then((o) => setError(o.ok ? null : o.message));
  const saveSets = async (exerciseId: string, sets: SetInput[]) => {
    const o = await actions.edit({ kind: 'sets', exerciseId, sets });
    return o.ok ? null : o.message;
  };
  const exercise = (id: string) => w.exercises.find((e) => e.id === id);
  const current = sheet && 'exerciseId' in sheet ? exercise(sheet.exerciseId) : undefined;

  const menuActions = (e: EditorExerciseView) => {
    const index = w.exercises.indexOf(e);
    const next = w.exercises[index + 1];
    return [
      {
        label: 'Add warm-up',
        onPress: () => run({ kind: 'sets', exerciseId: e.id, sets: withWarmup(e.sets) }),
      },
      ...(e.canAddTopSet
        ? [
            {
              label: 'Add top set',
              onPress: () => run({ kind: 'sets', exerciseId: e.id, sets: withTopSet(e.sets) }),
            },
          ]
        : []),
      ...(e.supersetGroup
        ? [
            {
              label: 'Remove from superset',
              onPress: () => run({ kind: 'unlink_superset', exerciseId: e.id }),
            },
          ]
        : next
          ? [
              {
                label: `Superset with ${next.name}`,
                onPress: () => run({ kind: 'link_superset', exerciseIds: [e.id, next.id] }),
              },
            ]
          : []),
      { label: 'Rest time', onPress: () => setSheet({ kind: 'rest', exerciseId: e.id }) },
      { label: 'Notes', onPress: () => setSheet({ kind: 'notes', exerciseId: e.id }) },
      {
        label: 'Remove exercise',
        destructive: true,
        onPress: () => setSheet({ kind: 'remove', exerciseId: e.id }),
      },
    ];
  };

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: c.bg }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <BackHeader title={w.name} />
        <Text style={[type.body, { color: c.inkMuted }]}>
          {w.phaseName} · {w.usedOn}
        </Text>
        {w.isDeload && (
          <Text style={[type.body, { color: c.ink }]}>
            Changing the deload’s sets or RPE cap in its settings rebuilds this workout.
          </Text>
        )}
        {!w.deletable && (
          <Text style={[type.body, { color: c.ink }]}>
            Kept because workouts you’ve done or missed use it. Put it on a day to use it again.
          </Text>
        )}
        {error && (
          <Text accessibilityRole="alert" style={[type.body, { color: c.plateRedText }]}>
            {error}
          </Text>
        )}
        <View style={styles.actions}>
          <Button label="Rename" variant="secondary" onPress={() => setSheet({ kind: 'rename' })} />
          {!w.isDeload && (
            <Button
              label="Duplicate workout"
              variant="secondary"
              onPress={() =>
                void actions.duplicate(w.workoutId).then((o) => {
                  setError(o.ok ? null : o.message);
                  if (o.ok) router.push(`/plan/${w.planId}/builder/${o.workoutId}`);
                })
              }
            />
          )}
        </View>

        {w.exercises.length === 0 && (
          <Text style={[type.body, { color: c.inkMuted }]}>No exercises yet.</Text>
        )}
        {w.exercises.map((e) => (
          <ExerciseCard
            key={e.id}
            exercise={e}
            restText={formatClock(e.restSec ?? w.defaultRestSec)}
            separate={separate[e.id] ?? !e.same}
            onSame={(same) => {
              setSeparate((s) => ({ ...s, [e.id]: !same }));
              const straight = e.sets.filter(isStraight);
              if (same && !e.same && straight[0]) {
                run({
                  kind: 'sets',
                  exerciseId: e.id,
                  sets: withStraightSets(e.sets, straight[0], straight.length),
                });
              }
            }}
            onSet={(index) => setSheet({ kind: 'set', exerciseId: e.id, index })}
            onAddSet={() => run({ kind: 'sets', exerciseId: e.id, sets: withSetAdded(e.sets) })}
            onMove={(direction) => run({ kind: 'move_exercise', exerciseId: e.id, direction })}
            onMenu={() => setSheet({ kind: 'menu', exerciseId: e.id })}
          />
        ))}
        <Button label="Add exercise" onPress={() => setSheet({ kind: 'picker' })} />
        {w.deletable && !w.isDeload && (
          <Button
            label="Delete workout"
            variant="destructive"
            onPress={() => setSheet({ kind: 'delete' })}
          />
        )}
      </ScrollView>

      <TextSheet
        visible={sheet?.kind === 'rename'}
        title="Workout name"
        initial={w.name}
        saveLabel="Rename"
        onSave={(name) => {
          close();
          run({ kind: 'rename_workout', workoutId: w.workoutId, name });
        }}
        onClose={close}
      />
      <ConfirmSheet
        visible={sheet?.kind === 'delete'}
        title={`Delete ${w.name}?`}
        message={
          w.usedOn === 'Not on any day'
            ? 'It isn’t on any day yet.'
            : `It comes off ${w.usedOn}. Workouts you’ve done or missed stay.`
        }
        confirmLabel="Delete workout"
        destructive
        onConfirm={() => {
          close();
          void actions.edit({ kind: 'delete_workout', workoutId: w.workoutId }).then((o) => {
            if (o.ok) router.back();
            else setError(o.message);
          });
        }}
        onCancel={close}
      />
      <SkillPicker
        visible={sheet?.kind === 'picker'}
        title="Add an exercise"
        onPick={(skillId) => {
          close();
          run({ kind: 'add_exercise', workoutId: w.workoutId, skillId });
        }}
        onClose={close}
      />
      <MenuSheet
        visible={sheet?.kind === 'menu' && current !== undefined}
        title={current?.name ?? ''}
        actions={current ? menuActions(current) : []}
        onClose={() => setSheet((s) => (s?.kind === 'menu' ? null : s))}
      />
      {sheet?.kind === 'set' && current && (
        <SetSheet
          visible
          {...setSheetProps(current, sheet.index)}
          skill={current.skill}
          unit={w.unit}
          increment={current.increment}
          onSave={(set, count) =>
            saveSets(
              current.id,
              sheet.index === 'group'
                ? withStraightSets(current.sets, set, count ?? 1)
                : current.sets.map((s, i) => (i === sheet.index ? set : s)),
            )
          }
          onRemove={
            sheet.index !== 'group' && current.sets.length > 1
              ? () =>
                  run({
                    kind: 'sets',
                    exerciseId: current.id,
                    sets: withoutSet(current.sets, sheet.index as number),
                  })
              : undefined
          }
          onClose={close}
        />
      )}
      {sheet?.kind === 'rest' && current && (
        <NumberSheet
          visible
          title={`${current.name}: rest between sets`}
          value={current.restSec ?? w.defaultRestSec}
          suffix="s"
          step={15}
          integer
          note={`Default: ${formatClock(w.defaultRestSec)}`}
          onDone={(restSec) => {
            close();
            run({ kind: 'exercise', exerciseId: current.id, restSec });
          }}
          onClose={close}
        />
      )}
      <TextSheet
        visible={sheet?.kind === 'notes' && current !== undefined}
        title={`${current?.name ?? ''}: notes`}
        initial={current?.notes ?? ''}
        saveLabel="Save notes"
        onSave={(notes) => {
          if (!current) return;
          close();
          run({ kind: 'exercise', exerciseId: current.id, notes: notes.trim() || null });
        }}
        onClose={close}
      />
      <ConfirmSheet
        visible={sheet?.kind === 'remove' && current !== undefined}
        title={`Remove ${current?.name ?? ''}?`}
        message={`It comes off ${w.name} on every day it’s used. Workouts you’ve logged keep it.`}
        confirmLabel="Remove exercise"
        destructive
        onConfirm={() => {
          if (!current) return;
          close();
          run({ kind: 'remove_exercise', exerciseId: current.id });
        }}
        onCancel={close}
      />
    </SafeAreaView>
  );
}

/** The set the sheet edits: one set, or the straight sets together with their count. */
function setSheetProps(e: EditorExerciseView, index: number | 'group') {
  if (index === 'group') {
    const straight = e.sets.filter(isStraight);
    const first = straight[0] ?? withLoadType(e.sets[0]!, e.loadTypes[0]!);
    return { title: `${e.name}: all sets`, set: first, count: straight.length };
  }
  return {
    title: `${e.name}: ${e.rows[index]?.label.toLowerCase() ?? 'set'}`,
    set: e.sets[index]!,
  };
}

function ExerciseCard({
  exercise: e,
  restText,
  separate,
  onSame,
  onSet,
  onAddSet,
  onMove,
  onMenu,
}: {
  exercise: EditorExerciseView;
  restText: string;
  separate: boolean;
  onSame: (same: boolean) => void;
  onSet: (index: number | 'group') => void;
  onAddSet: () => void;
  onMove: (direction: -1 | 1) => void;
  onMenu: () => void;
}) {
  const c = useColors();
  const type = useTypography();
  const straight = e.sets.filter(isStraight);
  const grouped = !separate && straight.length > 0;
  const firstStraight = e.sets.findIndex(isStraight);
  const icon = (label: string, spoken: string, onPress: () => void, disabled = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.icon, disabled && styles.off]}
    >
      <Text style={[type.title, { color: c.ink }]}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.line }]}>
      <View style={styles.row}>
        <Text accessibilityRole="header" style={[type.title, styles.grow, { color: c.ink }]}>
          {e.name}
        </Text>
        {icon('↑', `Move ${e.name} up`, () => onMove(-1), e.first)}
        {icon('↓', `Move ${e.name} down`, () => onMove(1), e.last)}
        {icon('⋯', `More for ${e.name}`, onMenu)}
      </View>
      {e.supersetText && (
        <Text style={[type.label, { color: c.plateBlue }]}>⇄ {e.supersetText}</Text>
      )}
      <Text style={[type.caption, { color: c.inkMuted }]}>
        {e.summary} · rest {restText}
        {e.notes ? ` · ${e.notes}` : ''}
      </Text>
      {straight.length > 1 && (
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel="Same for all sets"
          accessibilityState={{ checked: !separate }}
          onPress={() => onSame(separate)}
          style={styles.row}
        >
          <Text style={[type.title, { color: separate ? c.inkMuted : c.plateBlue }]}>
            {separate ? '☐' : '☑'}
          </Text>
          <Text style={[type.body, { color: c.ink }]}>Same for all sets</Text>
        </Pressable>
      )}
      {e.sets.map((s, i) => {
        if (grouped && isStraight(s) && i !== firstStraight) return null;
        const group = grouped && i === firstStraight;
        const row = e.rows[i]!;
        const label = group
          ? `${straight.length} ${straight.length === 1 ? 'set' : 'sets'}`
          : row.label;
        return (
          <Pressable
            key={i}
            accessibilityRole="button"
            accessibilityLabel={`${label}: ${row.text}. Edit`}
            onPress={() => onSet(group ? 'group' : i)}
            style={[styles.set, { backgroundColor: c.surfaceSunk }]}
          >
            <Text style={[type.label, styles.setLabel, { color: s.isWarmup ? c.inkMuted : c.ink }]}>
              {label}
            </Text>
            <Text style={[type.body, styles.grow, { color: s.isWarmup ? c.inkMuted : c.ink }]}>
              {row.text}
            </Text>
            <Text style={[type.body, { color: c.inkMuted }]}>✎</Text>
          </Pressable>
        );
      })}
      <Button
        label="Add set"
        variant="ghost"
        accessibilityLabel={`Add a set to ${e.name}`}
        onPress={onAddSet}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: spacing.screen, gap: spacing.cardGap, paddingBottom: spacing.xl },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  card: { borderWidth: 1, borderRadius: radius.card, padding: spacing.card, gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: touch.min },
  grow: { flexGrow: 1, flexShrink: 1 },
  icon: {
    minWidth: touch.min,
    minHeight: touch.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
  off: { opacity: 0.3 },
  set: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: touch.min,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.setRow,
  },
  setLabel: { minWidth: 72 },
});
