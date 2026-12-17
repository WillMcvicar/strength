// Push the rest back or pull it forward (FR-4.5, FR-4.6, DESIGN §3.8, D-3): the workout and every
// open one after it move by the same number of days, or nothing moves.
import { describeShift, planShift, type LocalDate } from '@/core';
import type { Db } from '@/data/db';
import { repositories, type Repositories } from '@/data/repositories';

import { exclusive, type ServiceContext, type ServiceResult } from './context';
import { reconcileTx } from './reconcile';
import { applyScheduleChange, scheduleScope } from './scheduleAccess';

export interface ShiftScheduleInput {
  plannedWorkoutId: string;
  /** Positive pushes back, negative pulls forward. */
  offsetDays: number;
}

export type ShiftScheduleError =
  | 'not_found'
  | 'plan_not_active'
  | 'session_in_progress'
  | 'not_open'
  | 'before_today'
  | 'before_last_completed'
  | 'same_day';

export type ShiftScheduleResult = ServiceResult<ShiftScheduleError, { endDate: LocalDate }>;

export function shiftSchedule(
  db: Db,
  input: ShiftScheduleInput,
  ctx: ServiceContext,
): Promise<ShiftScheduleResult> {
  return exclusive(db, async (tx) => {
    const r = repositories(tx);
    const result = await shiftScheduleTx(r, input, ctx);
    if (result.ok) await reconcileTx(r, ctx);
    return result;
  });
}

/** The shift without the final reconcile, for §8.4's do-now, which starts the session after it. */
export async function shiftScheduleTx(
  r: Repositories,
  input: ShiftScheduleInput,
  ctx: ServiceContext,
): Promise<ShiftScheduleResult> {
  const found = await scheduleScope(r, input.plannedWorkoutId);
  if (!found.ok) return found;
  const { plan, workout, workouts, sortOrder, inProgressId } = found.scope;

  const plan_ = planShift(workouts, workout.id, input.offsetDays, ctx.today, sortOrder);
  if (!plan_.ok) return { ok: false, reason: plan_.reason };
  // A workout being lifted stays on its day (it would otherwise finish on a later date).
  if (plan_.changes.some((c) => c.id === inProgressId)) {
    return { ok: false, reason: 'session_in_progress' };
  }
  if (plan_.changes.length > 0) {
    await applyScheduleChange(r, ctx, {
      planId: plan.id,
      type: 'shift',
      fromPlannedWorkoutId: workout.id,
      fromWeekIndex: workout.weekIndex,
      offsetDays: input.offsetDays,
      summary: describeShift(input.offsetDays, workout.scheduledDate),
      changes: plan_.changes,
    });
  }
  return { ok: true, endDate: plan_.endDate };
}
