// The session screen's sheets (FR-9.3, FR-9.4, FR-9.7, FR-9.9, DESIGN §7.6): the set editor, and
// the set, exercise, swap, add, note, leave, discard and finish menus. The screen decides which is
// open; the actions are the session view-model's.
import { router } from 'expo-router';

import { toDisplay } from '@/core';
import { stopRest } from '@/features/restTimer';
import {
  useSessionActions,
  type ActionResult,
  type SessionExerciseView,
  type SessionSetView,
  type SessionView,
} from '@/features/session';

import { spokenSetName } from '../setText';
import { ConfirmSheet } from './ConfirmSheet';
import { MenuSheet, type MenuAction } from './MenuSheet';
import { NumberSheet } from './NumberSheet';
import { SkillPicker } from './SkillPicker';
import { StopwatchSheet } from './StopwatchSheet';
import { TextSheet } from './TextSheet';

/** The set value being edited, and whether saving it also ticks the set. */
export type Editing = { setId: string; field: 'load' | 'reps' | 'time'; thenTick?: boolean } | null;
/** The session screen's open sheet or menu (DESIGN §7.6). */
export type SessionSheet =
  | { kind: 'set'; setId: string }
  | { kind: 'exercise'; exerciseId: string }
  | { kind: 'close' }
  | { kind: 'discard' }
  | { kind: 'finish' }
  | { kind: 'swap'; exerciseId: string }
  | { kind: 'add' }
  | { kind: 'note'; exerciseId: string }
  | null;

/** The load, reps or time editor for one set (FR-9.3). Loads are edited in the display unit. */
export function EditSheet({
  editing,
  session,
  find,
  onSave,
  onClose,
}: {
  editing: Editing;
  session: SessionView;
  find: (setId: string) => { exercise: SessionExerciseView; set: SessionSetView } | undefined;
  onSave: (value: number | null) => void;
  onClose: () => void;
}) {
  const target = editing ? find(editing.setId) : undefined;
  if (!editing || !target) return null;
  const { exercise, set } = target;
  const setName = spokenSetName(set.number, set).toLowerCase();
  if (editing.field === 'load') {
    return (
      <NumberSheet
        visible
        title={`${exercise.name}, ${setName} load`}
        value={
          set.loadKg === null ? null : Math.round(toDisplay(set.loadKg, session.unit) * 100) / 100
        }
        suffix={session.unit}
        step={exercise.increment}
        allowNegative={exercise.exercise.trackingType === 'bodyweight_plus_load'}
        note={set.isTopSet ? (exercise.lastTopSet ?? undefined) : undefined}
        onDone={onSave}
        onClose={onClose}
      />
    );
  }
  if (editing.field === 'time') {
    return (
      <StopwatchSheet
        visible
        title={`${exercise.name}, ${setName} time`}
        value={set.timeSec}
        onDone={onSave}
        onClose={onClose}
      />
    );
  }
  return (
    <NumberSheet
      visible
      title={`${exercise.name}, ${setName} reps`}
      value={set.reps}
      suffix="reps"
      step={1}
      integer
      onDone={onSave}
      onClose={onClose}
    />
  );
}

export function SessionMenus({
  sheet,
  session,
  find,
  needingRpe,
  unfinished,
  setSheet,
  report,
  onFinish,
  onSaveAndExit,
}: {
  sheet: SessionSheet;
  session: SessionView;
  find: (setId: string) => { exercise: SessionExerciseView; set: SessionSetView } | undefined;
  needingRpe: string[];
  unfinished: number;
  setSheet: (sheet: SessionSheet) => void;
  report: (result: ActionResult) => boolean;
  onFinish: () => void;
  onSaveAndExit: () => void;
}) {
  const actions = useSessionActions(session.id);
  const close = () => setSheet(null);
  const exerciseOf = (id: string) => session.exercises.find((e) => e.id === id);

  if (sheet?.kind === 'set') {
    const target = find(sheet.setId);
    if (!target) return null;
    const { set, exercise } = target;
    const items: MenuAction[] = [
      {
        label: set.isWarmup ? 'Mark as working set' : 'Mark as warm-up',
        onPress: () => void actions.markWarmup(set.id, !set.isWarmup).then(report),
      },
      {
        label: set.status === 'failed' ? 'Mark as not failed' : 'Mark as failed',
        onPress: () => void actions.markFailed(set.id, set.status !== 'failed').then(report),
      },
      {
        label: 'Delete set',
        destructive: true,
        onPress: () => void actions.deleteSet(set.id).then(report),
      },
    ];
    return (
      <MenuSheet
        visible
        title={`${exercise.name}, ${spokenSetName(set.number, set).toLowerCase()}`}
        actions={items}
        onClose={close}
      />
    );
  }
  if (sheet?.kind === 'exercise') {
    const exercise = exerciseOf(sheet.exerciseId);
    if (!exercise) return null;
    return (
      <MenuSheet
        visible
        title={exercise.name}
        actions={[
          {
            label: 'Swap exercise',
            onPress: () => setSheet({ kind: 'swap', exerciseId: exercise.id }),
          },
          {
            label: exercise.notes ? 'Edit note' : 'Add note',
            onPress: () => setSheet({ kind: 'note', exerciseId: exercise.id }),
          },
          {
            label: 'Add warm-up set',
            onPress: () => void actions.addSet(exercise.id, true).then(report),
          },
          ...(exercise.increase
            ? [
                {
                  label: `Revert increase (${exercise.increase.amount})`,
                  onPress: () => void actions.revertIncrease(exercise.id).then(report),
                },
              ]
            : []),
          {
            label: 'View history',
            onPress: () => {
              close();
              router.push(`/skill/${exercise.skillId}`);
            },
          },
          {
            label: 'Remove exercise',
            destructive: true,
            onPress: () => void actions.removeExercise(exercise.id).then(report),
          },
        ]}
        onClose={close}
      />
    );
  }
  if (sheet?.kind === 'swap') {
    const exercise = exerciseOf(sheet.exerciseId);
    return (
      <SkillPicker
        visible
        title={`Swap ${exercise?.name.toLowerCase() ?? 'exercise'} for…`}
        muscle={exercise?.muscleGroup ?? null}
        exclude={exercise?.skillId}
        onPick={(skillId) => {
          close();
          void actions.swapExercise(sheet.exerciseId, skillId).then(report);
        }}
        onClose={close}
      />
    );
  }
  if (sheet?.kind === 'add') {
    return (
      <SkillPicker
        visible
        title="Add an exercise"
        onPick={(skillId) => {
          close();
          void actions.addExercise(skillId).then(report);
        }}
        onClose={close}
      />
    );
  }
  if (sheet?.kind === 'note') {
    const exercise = exerciseOf(sheet.exerciseId);
    if (!exercise) return null;
    return (
      <TextSheet
        visible
        title={`Note for ${exercise.name}`}
        initial={exercise.notes ?? ''}
        saveLabel="Save note"
        onSave={(notes) => {
          close();
          void actions.exerciseNote(exercise.id, notes).then(report);
        }}
        onClose={close}
      />
    );
  }
  if (sheet?.kind === 'close') {
    return (
      <MenuSheet
        visible
        title="Leave this workout?"
        closeLabel="Keep going"
        actions={[
          { label: 'Save and exit', onPress: onSaveAndExit },
          {
            label: 'Discard workout',
            destructive: true,
            onPress: () => setSheet({ kind: 'discard' }),
          },
        ]}
        onClose={close}
      />
    );
  }
  if (sheet?.kind === 'discard') {
    return (
      <ConfirmSheet
        visible
        title="Discard this workout?"
        message="Every set you logged in it will be deleted. The workout stays in your plan to do."
        confirmLabel="Discard workout"
        cancelLabel="Keep workout"
        destructive
        onConfirm={() => {
          close();
          void stopRest();
          void actions.discard().then((result) => report(result) && router.back());
        }}
        onCancel={close}
      />
    );
  }
  if (sheet?.kind === 'finish') {
    const parts = [
      unfinished > 0
        ? `${unfinished} ${unfinished === 1 ? 'set isn’t' : 'sets aren’t'} done.`
        : null,
      needingRpe.length > 0 ? `Still waiting for an RPE: ${needingRpe.join(', ')}.` : null,
    ];
    return (
      <ConfirmSheet
        visible
        title="Finish anyway?"
        message={parts.filter(Boolean).join(' ')}
        confirmLabel="Finish workout"
        cancelLabel="Keep going"
        onConfirm={onFinish}
        onCancel={close}
      />
    );
  }
  return null;
}
