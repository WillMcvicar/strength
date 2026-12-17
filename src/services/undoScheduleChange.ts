// Undo (FR-4.13, DESIGN §3.8, C-3): the latest schedule change not yet undone writes its `from`
// dates back, while none of the workouts it moved has been completed or skipped since.
import { canUndo } from '@/core';
import type { Db } from '@/data/db';
import { repositories } from '@/data/repositories';

import { exclusive, type ServiceContext, type ServiceResult } from './context';
import { reconcileTx } from './reconcile';

export type UndoScheduleChangeError =
  'not_found' | 'plan_not_active' | 'undone' | 'not_latest' | 'workout_done';

export function undoScheduleChange(
  db: Db,
  input: { changeId: string },
  ctx: ServiceContext,
): Promise<ServiceResult<UndoScheduleChangeError>> {
  return exclusive(db, async (tx) => {
    const r = repositories(tx);
    const change = await r.scheduleChanges.get(input.changeId);
    if (!change) return { ok: false, reason: 'not_found' };
    const plan = await r.plans.get(change.planId);
    if (!plan || plan.status !== 'active') return { ok: false, reason: 'plan_not_active' };

    const latest = (await r.scheduleChanges.listByPlan(plan.id)).find((c) => c.undoneAt === null);
    const workouts = await r.plannedWorkouts.listByPlan(plan.id);
    const allowed = canUndo(
      {
        changes: change.payload.changes,
        undone: change.undoneAt !== null,
        latest: latest?.id === change.id,
      },
      workouts,
    );
    if (!allowed.ok) return allowed;

    const exists = new Set(workouts.map((w) => w.id));
    for (const c of change.payload.changes) {
      if (exists.has(c.id)) await r.plannedWorkouts.update(c.id, { scheduledDate: c.from });
    }
    await r.scheduleChanges.markUndone(change.id, ctx.now);
    await reconcileTx(r, ctx);
    return { ok: true };
  });
}
