// Skip (FR-4.12): a workout marked skipped rather than missed. It isn't a schedule change, so it
// isn't in the schedule history, but it does block undoing a change that moved it (C-3).
import type { Db } from '@/data/db';
import { repositories } from '@/data/repositories';

import { exclusive, type ServiceContext, type ServiceResult } from './context';
import { reconcileTx } from './reconcile';
import { scheduleScope } from './scheduleAccess';

export type SkipWorkoutError = 'not_found' | 'plan_not_active' | 'not_open' | 'session_in_progress';

export function skipWorkout(
  db: Db,
  input: { plannedWorkoutId: string },
  ctx: ServiceContext,
): Promise<ServiceResult<SkipWorkoutError>> {
  return exclusive(db, async (tx) => {
    const r = repositories(tx);
    const found = await scheduleScope(r, input.plannedWorkoutId);
    if (!found.ok) return found;
    const { workout, inProgressId } = found.scope;
    if (workout.status !== 'upcoming') return { ok: false, reason: 'not_open' };
    // Finish or discard it instead (FR-9.8, FR-9.11).
    if (workout.id === inProgressId) return { ok: false, reason: 'session_in_progress' };

    await r.plannedWorkouts.update(workout.id, { status: 'skipped', skippedAt: ctx.now });
    await reconcileTx(r, ctx);
    return { ok: true };
  });
}
