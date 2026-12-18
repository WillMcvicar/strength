// The Plan builder's writes (DESIGN §7.10, §6.6): every change is a service call, and a refusal
// comes back in plain words. Schedule changes on a running plan move the workout reminder.
import { useCallback, useState } from 'react';

import type { DeloadInsertRejection } from '@/core/deload';
import { createPlan } from '@/services/createPlan';
import type { ServiceResult } from '@/services/context';
import { deletePlan, type DeletePlanError } from '@/services/deletePlan';
import { duplicateWorkout } from '@/services/duplicateWorkout';
import {
  editBlueprint,
  type BlueprintEdit,
  type EditBlueprintError,
} from '@/services/editBlueprint';
import { insertDeload } from '@/services/insertDeload';
import { removeDeload } from '@/services/removeDeload';
import { updatePlanSkill, type UpdatePlanSkillError } from '@/services/updatePlanSkill';

import { useDb } from './database';
import { syncWorkoutReminder } from './reminder';
import type { Outcome } from './schedule';
import { serviceContext } from './serviceContext';

export type { BlueprintEdit } from '@/services/editBlueprint';

const IN_PROGRESS = 'Finish or discard the workout in progress first.';
const GONE = 'This is no longer part of the plan.';
const STARTED =
  'Once a plan has started, its length, cycles, training days and deloads stay as they are.';

export const EDIT_MESSAGES: Record<EditBlueprintError, string> = {
  not_found: GONE,
  plan_ended: 'This plan has ended, so it can’t be changed.',
  not_draft: STARTED,
  rules_locked: 'TM % and increase rules are fixed once you’ve logged a workout in this plan.',
  session_in_progress: IN_PROGRESS,
  bad_value: 'That value isn’t allowed here.',
  too_short: 'Each part of a phase needs at least one week.',
  too_long: 'A plan can be at most 52 weeks long.',
  skill_not_found: 'This exercise is no longer in your library.',
  no_working_sets: 'An exercise needs at least one working set.',
  load_type: 'This exercise can’t use that load type.',
  top_set: 'A top set needs 1–5 reps and a target RPE, and can’t be AMRAP or a warm-up.',
  reps: 'Reps run from 1 to 100, lowest first.',
  time: 'Enter a time in whole seconds.',
  rpe: 'RPE runs from 6 to 10 in half steps, lowest first.',
  percent: 'A % of TM must be above 0% and at most 120%.',
  fixed_load: 'Enter a load of 0 or more.',
};

const DELOAD_MESSAGES: Record<'not_found' | 'not_draft' | DeloadInsertRejection, string> = {
  not_found: GONE,
  not_draft: STARTED,
  length_out_of_range: 'A deload lasts 1 or 2 weeks.',
  bad_week: 'Pick a week inside the plan.',
  too_long: 'A plan can be at most 52 weeks long.',
  no_training_phase_before: 'A deload goes after training weeks.',
  next_to_deload: 'There’s already a deload there.',
};

const REMOVE_DELOAD_MESSAGES: Record<'not_found' | 'not_draft' | 'not_deload', string> = {
  not_found: GONE,
  not_draft: STARTED,
  not_deload: GONE,
};

export const DELETE_PLAN_MESSAGES: Record<DeletePlanError, string> = {
  not_found: 'This plan no longer exists.',
  session_in_progress: IN_PROGRESS,
};

export const PLAN_SKILL_MESSAGES: Record<UpdatePlanSkillError, string> = {
  not_found: 'This lift is no longer in the plan.',
  plan_ended: 'This plan has ended, so it can’t be changed.',
  locked: 'These change when you confirm them in a Cycle Review.',
  bad_value: 'Enter a 1RM above zero, and a TM % from 50% to 100%.',
};

const SCHEDULE_EDITS = new Set<BlueprintEdit['kind']>([
  'add_slot',
  'remove_slot',
  'slot_workout',
  'copy_week',
  'delete_workout',
]);

export interface BuilderActions {
  edit: (change: BlueprintEdit) => Promise<Outcome<{ createdId: string | null }>>;
  duplicate: (workoutId: string) => Promise<Outcome<{ workoutId: string }>>;
  /** FR-2.12: a deload after this plan week, in a draft. */
  addDeload: (afterWeek: number, lengthWeeks: number) => Promise<Outcome>;
  removeDeload: (deloadPhaseId: string) => Promise<Outcome>;
  busy: boolean;
}

function useTracked() {
  const [busy, setBusy] = useState(false);
  const track = useCallback(async <T>(task: () => Promise<T>): Promise<T> => {
    setBusy(true);
    try {
      return await task();
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, track };
}

const worded = <E extends string, P extends object>(
  result: ServiceResult<E, P>,
  messages: Record<E, string>,
): Outcome<P> => (result.ok ? result : { ok: false, message: messages[result.reason] });

export function useBuilderActions(planId: string): BuilderActions {
  const db = useDb();
  const { busy, track } = useTracked();
  const edit = useCallback(
    (change: BlueprintEdit) =>
      track(async () => {
        const result = await editBlueprint(db, { planId, edit: change }, serviceContext());
        // The change is saved either way; a reminder that fails to move is retried at reconcile.
        if (result.ok && SCHEDULE_EDITS.has(change.kind)) syncWorkoutReminder(db).catch(() => null);
        return worded(result, EDIT_MESSAGES);
      }),
    [db, planId, track],
  );
  const duplicate = useCallback(
    (workoutId: string) =>
      track(async () =>
        worded(await duplicateWorkout(db, { planId, workoutId }, serviceContext()), {
          not_found: GONE,
          plan_ended: EDIT_MESSAGES.plan_ended,
        }),
      ),
    [db, planId, track],
  );
  const addDeload = useCallback(
    (afterWeek: number, lengthWeeks: number) =>
      track(async () => {
        const result = await insertDeload(db, { planId, afterWeek, lengthWeeks }, serviceContext());
        return result.ok ? { ok: true as const } : worded(result, DELOAD_MESSAGES);
      }),
    [db, planId, track],
  );
  const remove = useCallback(
    (deloadPhaseId: string) =>
      track(async () =>
        worded(
          await removeDeload(db, { planId, deloadPhaseId }, serviceContext()),
          REMOVE_DELOAD_MESSAGES,
        ),
      ),
    [db, planId, track],
  );
  return { edit, duplicate, addDeload, removeDeload: remove, busy };
}

/** "Build a plan" (FR-2.4): a new draft, opened in the builder. */
/** "Build a plan" (FR-2.4): a new draft's id, or null when it couldn't be saved. */
export function useCreatePlan(): { create: () => Promise<string | null>; busy: boolean } {
  const db = useDb();
  const { busy, track } = useTracked();
  const create = useCallback(
    () =>
      track(async () => {
        try {
          return (await createPlan(db, {}, serviceContext())).planId;
        } catch {
          return null;
        }
      }),
    [db, track],
  );
  return { create, busy };
}

/** Delete plan (§7.9, D-48): history and PRs are kept. */
export function useDeletePlan(): { remove: (planId: string) => Promise<Outcome>; busy: boolean } {
  const db = useDb();
  const { busy, track } = useTracked();
  const remove = useCallback(
    (planId: string) =>
      track(async () => {
        const result = await deletePlan(db, { planId }, serviceContext());
        if (result.ok) syncWorkoutReminder(db).catch(() => null);
        return worded(result, DELETE_PLAN_MESSAGES);
      }),
    [db, track],
  );
  return { remove, busy };
}

/** The plan's 1RM or TM % for one lift (FR-3.3b, D-48). */
export function useUpdatePlanSkill(planId: string): {
  update: (
    skillId: string,
    change: { oneRmKg?: number; tmPercent?: number | null },
  ) => Promise<Outcome>;
  busy: boolean;
} {
  const db = useDb();
  const { busy, track } = useTracked();
  const update = useCallback(
    (skillId: string, change: { oneRmKg?: number; tmPercent?: number | null }) =>
      track(async () =>
        worded(
          await updatePlanSkill(db, { planId, skillId, ...change }, serviceContext()),
          PLAN_SKILL_MESSAGES,
        ),
      ),
    [db, planId, track],
  );
  return { update, busy };
}
