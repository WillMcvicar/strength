// "Remove deload" in a draft (D-48; FR-2.11, FR-2.12, D-23). The deload and its generated
// workouts go, and a continuation right after it joins the part before it again. A running
// plan's deloads stay: removing one moves dates, which arrives with "Deload now" in v1.1.
import { planDeloadRemoval } from '@/core/builder';
import type { Db } from '@/data/db';
import { repositories } from '@/data/repositories';

import { exclusive, type ServiceContext, type ServiceResult } from './context';

export type RemoveDeloadResult = ServiceResult<'not_found' | 'not_draft' | 'not_deload'>;

// No reconcile: drafts have no planned workouts, and reconcile skips them (DESIGN §2.5).
export function removeDeload(
  db: Db,
  input: { planId: string; deloadPhaseId: string },
  ctx: ServiceContext,
): Promise<RemoveDeloadResult> {
  return exclusive(db, async (tx) => {
    const r = repositories(tx);
    const plan = await r.plans.get(input.planId);
    if (!plan) return { ok: false, reason: 'not_found' };
    if (plan.status !== 'draft') return { ok: false, reason: 'not_draft' };

    const removal = planDeloadRemoval(
      await r.blueprints.phasesOfPlan(plan.id),
      input.deloadPhaseId,
    );
    if (!removal.ok) return removal;
    for (const id of removal.deleteIds) await r.blueprints.deletePhase(id);
    for (const { id, patch } of removal.updates) await r.blueprints.updatePhase(id, patch);
    await r.plans.update(plan.id, { updatedAt: ctx.now });
    return { ok: true };
  });
}
