// Move this one only (FR-4.7, DESIGN §3.8, D-4): one workout to another date, the rest unchanged.
// A day that already has a workout is allowed; the caller warns and the user confirms first.
import { daysBetween, describeMove, planMove, type LocalDate } from '@/core';
import type { Db } from '@/data/db';
import { repositories } from '@/data/repositories';

import { exclusive, type ServiceContext, type ServiceResult } from './context';
import { reconcileTx } from './reconcile';
import { applyScheduleChange, scheduleScope } from './scheduleAccess';

export type MoveWorkoutError =
  | 'not_found'
  | 'plan_not_active'
  | 'session_in_progress'
  | 'not_open'
  | 'before_today'
  | 'same_date';

/** `sharesDayWith`: the workouts already on the new date. */
export type MoveWorkoutResult = ServiceResult<MoveWorkoutError, { sharesDayWith: string[] }>;

export function moveWorkout(
  db: Db,
  input: { plannedWorkoutId: string; to: LocalDate },
  ctx: ServiceContext,
): Promise<MoveWorkoutResult> {
  return exclusive(db, async (tx) => {
    const r = repositories(tx);
    const found = await scheduleScope(r, input.plannedWorkoutId);
    if (!found.ok) return found;
    const { plan, workout, workouts, cycleWorkouts, inProgressId } = found.scope;

    const move = planMove(workouts, workout.id, input.to, ctx.today);
    if (!move.ok) return move;
    if (workout.id === inProgressId) return { ok: false, reason: 'session_in_progress' };

    const name = cycleWorkouts.get(workout.cycleWorkoutId)?.name ?? 'Workout';
    await applyScheduleChange(r, ctx, {
      planId: plan.id,
      type: 'move',
      fromPlannedWorkoutId: workout.id,
      fromWeekIndex: workout.weekIndex,
      offsetDays: daysBetween(move.change.from, move.change.to),
      summary: describeMove(name, move.change.from, move.change.to),
      changes: [move.change],
    });
    await reconcileTx(r, ctx);
    return { ok: true, sharesDayWith: move.sharesDayWith };
  });
}
