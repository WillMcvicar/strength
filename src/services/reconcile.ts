// DESIGN §2.5: the state that changes because a day passes or a schedule changes. It runs on app
// start, on return to the foreground and at local midnight (src/features/reconcile.ts), and at
// the end of every service that changes plan state. Running it twice changes nothing.
import { programState } from '@/core';
import type { Db } from '@/data/db';
import { repositories, type Repositories } from '@/data/repositories';

import { exclusive, type ServiceContext } from './context';
import { syncReviewsTx } from './reviewSync';

export function reconcile(db: Db, ctx: ServiceContext): Promise<{ ok: true }> {
  return exclusive(db, async (tx) => {
    await reconcileTx(repositories(tx), ctx);
    return { ok: true as const };
  });
}

/** The body of `reconcile`, for a service that holds the transaction. */
export async function reconcileTx(r: Repositories, ctx: ServiceContext): Promise<void> {
  const plan = await r.plans.current();
  // Ended plans are skipped entirely; a paused plan skips steps 1–3 (C-2).
  if (!plan || plan.status !== 'active') return;

  // Steps 1–2: create the Cycle Reviews and the Final Review now due, then refresh or withdraw
  // the pending ones (§3.11, D-21). The Final Review is created before step 3 can end the plan.
  await syncReviewsTx(r, ctx, plan);

  // Step 3. A plan whose last day has passed with missed workouts stays active: Today offers to
  // push the rest back (FR-4.14), derived from the same `programState`.
  const workouts = await r.plannedWorkouts.listByPlan(plan.id);
  const inProgress = await r.sessions.inProgress();
  const running = new Set(inProgress?.plannedWorkoutId ? [inProgress.plannedWorkoutId] : []);
  if (programState(workouts, ctx.today, running) === 'done') {
    await r.plans.update(plan.id, {
      status: 'completed',
      endedAt: ctx.now,
      endedOn: ctx.today,
      updatedAt: ctx.now,
    });
  }
  // Step 4, the workout-day reminder, is a device notification rather than a database write, so
  // the app reschedules it after reconcile (src/features/reminder.ts, §2.6).
}
