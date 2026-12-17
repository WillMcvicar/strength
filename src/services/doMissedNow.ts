// "Do now and push the rest back" (FR-7.6, DESIGN §8.4): the missed workout moves to today with
// every open workout after it, and its session starts. One transaction, so a failed start leaves
// the schedule as it was.
import { daysBetween } from '@/core';
import type { Db } from '@/data/db';
import { repositories } from '@/data/repositories';

import { exclusive, type ServiceContext, type ServiceResult } from './context';
import { reconcileTx } from './reconcile';
import { shiftScheduleTx, type ShiftScheduleError } from './shiftSchedule';
import { startSessionTx, type StartSessionError } from './startSession';

export type DoMissedNowError = ShiftScheduleError | StartSessionError | 'not_missed';

export function doMissedNow(
  db: Db,
  input: { plannedWorkoutId: string },
  ctx: ServiceContext,
): Promise<ServiceResult<DoMissedNowError, { sessionId: string }>> {
  return exclusive(db, async (tx) => {
    const r = repositories(tx);
    // Checked first: the start would refuse it, after the shift had been written.
    if (await r.sessions.inProgress()) return { ok: false, reason: 'session_in_progress' };
    const workout = await r.plannedWorkouts.get(input.plannedWorkoutId);
    if (!workout) return { ok: false, reason: 'not_found' };
    if (workout.scheduledDate > ctx.today) return { ok: false, reason: 'not_missed' };

    const offsetDays = daysBetween(workout.scheduledDate, ctx.today);
    if (offsetDays > 0) {
      const shifted = await shiftScheduleTx(r, { plannedWorkoutId: workout.id, offsetDays }, ctx);
      if (!shifted.ok) return shifted;
    }
    const started = await startSessionTx(tx, { plannedWorkoutId: workout.id }, ctx);
    if (!started.ok) {
      if (offsetDays === 0) return started;
      // Unreachable after the checks above; throwing rolls the shift back (C-15).
      throw new Error(`doMissedNow: the shifted workout didn't start (${started.reason})`);
    }
    await reconcileTx(r, ctx);
    return started;
  });
}
