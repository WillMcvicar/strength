// What every schedule change reads first (DESIGN §3.8): the workout, its active plan, the plan's
// whole schedule in order, and the workout with a session in progress, which must not move.
import type { CycleWorkout, DateChange, Plan, PlannedWorkout, ScheduleChange } from '@/core';
import type { Repositories } from '@/data/repositories';

import type { ServiceContext } from './context';

export interface ScheduleScope {
  plan: Plan;
  workout: PlannedWorkout;
  workouts: PlannedWorkout[];
  /** Cycle workout → `sort_order`, for schedule order on a shared day (§3.8). */
  sortOrder: Map<string, number>;
  cycleWorkouts: Map<string, CycleWorkout>;
  /** The planned workout whose session is in progress, if any. */
  inProgressId: string | null;
}

export async function scheduleScope(
  r: Repositories,
  plannedWorkoutId: string,
): Promise<
  { ok: true; scope: ScheduleScope } | { ok: false; reason: 'not_found' | 'plan_not_active' }
> {
  const workout = await r.plannedWorkouts.get(plannedWorkoutId);
  if (!workout) return { ok: false, reason: 'not_found' };
  const plan = await r.plans.get(workout.planId);
  if (!plan) return { ok: false, reason: 'not_found' };
  if (plan.status !== 'active') return { ok: false, reason: 'plan_not_active' };
  const cycleWorkouts = new Map((await r.blueprints.workoutsOfPlan(plan.id)).map((w) => [w.id, w]));
  const inProgress = await r.sessions.inProgress();
  return {
    ok: true,
    scope: {
      plan,
      workout,
      workouts: await r.plannedWorkouts.listByPlan(plan.id),
      sortOrder: new Map([...cycleWorkouts].map(([id, w]) => [id, w.sortOrder])),
      cycleWorkouts,
      inProgressId: inProgress?.plannedWorkoutId ?? null,
    },
  };
}

/** Writes the new dates and the history row undo reads back (FR-4.13, §4.5). */
export async function applyScheduleChange(
  r: Repositories,
  ctx: ServiceContext,
  row: Pick<
    ScheduleChange,
    'planId' | 'type' | 'fromPlannedWorkoutId' | 'fromWeekIndex' | 'offsetDays' | 'summary'
  > & { changes: DateChange[] },
): Promise<void> {
  for (const change of row.changes) {
    await r.plannedWorkouts.update(change.id, { scheduledDate: change.to });
  }
  const { changes, ...rest } = row;
  await r.scheduleChanges.insert({
    ...rest,
    id: ctx.newId(),
    payload: { changes },
    createdAt: ctx.now,
    undoneAt: null,
  });
}
