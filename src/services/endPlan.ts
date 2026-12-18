// End a plan early (FR-4.15, D-24, DESIGN §8.6): pending reviews are discarded (the screen offers
// to complete them first), the plan is `abandoned` from today, and no Final Review is created.
// Open workouts dated from today on show "Not done (plan ended)" and don't count (§3.7).
import type { Repositories } from '@/data/repositories';
import { repositories } from '@/data/repositories';
import type { Db } from '@/data/db';

import { exclusive, type ServiceContext, type ServiceResult } from './context';
import { reconcileTx } from './reconcile';

export type EndPlanError = 'not_found' | 'not_current' | 'session_in_progress';

export function endPlan(
  db: Db,
  input: { planId: string },
  ctx: ServiceContext,
): Promise<ServiceResult<EndPlanError>> {
  return exclusive(db, async (tx) => {
    const r = repositories(tx);
    const ended = await endPlanTx(r, input.planId, ctx);
    if (!ended.ok) return ended;
    await reconcileTx(r, ctx);
    return { ok: true };
  });
}

/** The body of `endPlan`, for a caller that holds the transaction (starting a new plan, §8.1). */
export async function endPlanTx(
  r: Repositories,
  planId: string,
  ctx: Pick<ServiceContext, 'today' | 'now'>,
): Promise<ServiceResult<EndPlanError>> {
  const plan = await r.plans.get(planId);
  if (!plan) return { ok: false, reason: 'not_found' };
  if (plan.status !== 'active' && plan.status !== 'paused') {
    return { ok: false, reason: 'not_current' };
  }
  // A workout in progress belongs to the plan: it is finished or discarded first.
  const inProgress = await r.sessions.inProgress();
  if (inProgress?.planId === plan.id) return { ok: false, reason: 'session_in_progress' };

  for (const review of await r.reviews.listByPlan(plan.id)) {
    if (review.status === 'pending') await r.reviews.delete(review.id);
  }
  await r.plans.update(plan.id, {
    status: 'abandoned',
    endedAt: ctx.now,
    endedOn: ctx.today,
    updatedAt: ctx.now,
  });
  return { ok: true };
}
