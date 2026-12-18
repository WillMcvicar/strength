// Slot changes from the builder (FR-2.4, FR-2.6, FR-2.9, C-5, D-20, D-48). On a draft a slot is
// only a row. On a running plan a change reaches the planned workouts: an added slot is generated
// for the weeks after the current one, a removed slot loses its workouts still to do, and a slot
// switched to another workout switches those. Done, skipped and missed workouts never change.
//
// Each change is planned first and applied after, so a refusal comes before anything is written.
import { openFrom, planSlotRemoval, plannedForNewSlot } from '@/core/schedule/edits';
import type { CycleSlot, Phase, Plan, PlannedWorkout } from '@/core/types';
import type { Repositories } from '@/data/repositories';

import type { ServiceContext } from './context';

export type SlotPlan =
  { ok: true; apply: () => Promise<void> } | { ok: false; reason: 'session_in_progress' };

async function schedule(
  r: Repositories,
  plan: Plan,
): Promise<{ workouts: PlannedWorkout[]; inProgressId: string | null }> {
  const [workouts, inProgress] = await Promise.all([
    r.plannedWorkouts.listByPlan(plan.id),
    r.sessions.inProgress(),
  ]);
  return { workouts, inProgressId: inProgress?.plannedWorkoutId ?? null };
}

/**
 * Removing slots (C-5). On a running plan, a slot keeps its row, retired, while planned workouts
 * refer to it. Refused while a workout it would delete has a session in progress (D-46).
 */
export async function planRemoveSlots(
  r: Repositories,
  plan: Plan,
  phases: readonly Phase[],
  slots: readonly CycleSlot[],
  ctx: ServiceContext,
): Promise<SlotPlan> {
  if (plan.status === 'draft') {
    return {
      ok: true,
      apply: async () => {
        for (const s of slots) await r.blueprints.deleteSlot(s.id);
      },
    };
  }
  const { workouts, inProgressId } = await schedule(r, plan);
  const removals = slots.map((slot) => ({
    slot,
    ...planSlotRemoval({ slot, phases, workouts, today: ctx.today }),
  }));
  if (inProgressId && removals.some((x) => x.deleteIds.includes(inProgressId))) {
    return { ok: false, reason: 'session_in_progress' };
  }
  return {
    ok: true,
    apply: async () => {
      for (const x of removals) {
        await r.plannedWorkouts.deleteMany(x.deleteIds);
        if (x.retiredFromGroupWeek === null) await r.blueprints.deleteSlot(x.slot.id);
        else {
          await r.blueprints.updateSlot(x.slot.id, {
            retiredFromGroupWeek: x.retiredFromGroupWeek,
          });
        }
      }
    },
  };
}

/** Adding slots (C-5): on a running plan, each is generated for the weeks after the current one. */
export async function addSlots(
  r: Repositories,
  plan: Plan,
  phases: readonly Phase[],
  rows: readonly CycleSlot[],
  ctx: ServiceContext,
): Promise<void> {
  for (const row of rows) await r.blueprints.insertSlot(row);
  if (plan.status === 'draft') return;
  const slots = await r.blueprints.slotsOfPlan(plan.id);
  let workouts = await r.plannedWorkouts.listByPlan(plan.id);
  for (const slot of rows) {
    const generated = plannedForNewSlot(
      {
        planId: plan.id,
        startDate: plan.startDate!,
        phases,
        slot,
        slots,
        workouts,
        today: ctx.today,
      },
      ctx.newId,
    );
    await r.plannedWorkouts.insertMany(generated);
    workouts = [...workouts, ...generated];
  }
}

/**
 * Pointing a slot at another workout of its phase (D-20). On a running plan its workouts still
 * to do from today switch too, this week's included (D-48).
 */
export async function planSwitchSlot(
  r: Repositories,
  plan: Plan,
  slot: CycleSlot,
  workoutId: string,
  ctx: ServiceContext,
): Promise<SlotPlan> {
  const open =
    plan.status === 'draft' ? [] : openFrom((await schedule(r, plan)).workouts, slot.id, ctx.today);
  const inProgress = plan.status === 'draft' ? null : await r.sessions.inProgress();
  if (inProgress && open.some((w) => w.id === inProgress.plannedWorkoutId)) {
    return { ok: false, reason: 'session_in_progress' };
  }
  return {
    ok: true,
    apply: async () => {
      await r.blueprints.updateSlot(slot.id, { cycleWorkoutId: workoutId });
      for (const w of open) await r.plannedWorkouts.update(w.id, { cycleWorkoutId: workoutId });
    },
  };
}
