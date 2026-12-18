// Delete a plan, in any state, from Plan Detail or My plans (DESIGN §7.9, §4.4; D-48). The
// blueprint, schedule, reviews and tracks go with it; sessions, 1RM history and PRs stay, with
// `plan_id` set to null (SRS §4), so history and records are kept.
import type { Db } from '@/data/db';
import { repositories } from '@/data/repositories';

import { exclusive, type ServiceContext, type ServiceResult } from './context';
import { reconcileTx } from './reconcile';

export type DeletePlanError = 'not_found' | 'session_in_progress';

export function deletePlan(
  db: Db,
  input: { planId: string },
  ctx: ServiceContext,
): Promise<ServiceResult<DeletePlanError>> {
  return exclusive(db, async (tx) => {
    const r = repositories(tx);
    if (!(await r.plans.get(input.planId))) return { ok: false, reason: 'not_found' };
    // D-46: a workout in progress would lose its plan mid-session.
    if ((await r.sessions.inProgress())?.planId === input.planId) {
      return { ok: false, reason: 'session_in_progress' };
    }
    await r.plans.delete(input.planId);
    await reconcileTx(r, ctx);
    return { ok: true };
  });
}
