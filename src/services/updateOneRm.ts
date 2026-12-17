// Set a 1RM between plans (FR-3.11, AC-20): after a test day, a layoff or an injury. It can go up
// or down (the screen confirms a lower value) and carries an optional note. While a plan is
// running, 1RMs change only through its reviews (FR-3.4). The next plan pre-fills from it (FR-3.3).
import type { Db } from '@/data/db';
import { repositories } from '@/data/repositories';

import { exclusive, type ServiceContext, type ServiceResult } from './context';

export type UpdateOneRmError = 'not_found' | 'plan_running' | 'bad_value';

// No reconcile: no plan is running, so there is no plan state to change.
export function updateOneRm(
  db: Db,
  input: { skillId: string; oneRmKg: number; note?: string | null },
  ctx: ServiceContext,
): Promise<ServiceResult<UpdateOneRmError>> {
  return exclusive(db, async (tx) => {
    const r = repositories(tx);
    if (!(await r.skills.get(input.skillId))) return { ok: false, reason: 'not_found' };
    if (await r.plans.current()) return { ok: false, reason: 'plan_running' };
    if (!Number.isFinite(input.oneRmKg) || input.oneRmKg <= 0) {
      return { ok: false, reason: 'bad_value' };
    }
    await r.oneRepMax.insert({
      id: ctx.newId(),
      skillId: input.skillId,
      oneRmKg: input.oneRmKg,
      source: 'manual',
      planId: null,
      effectiveFromWeekIndex: null,
      cycleReviewId: null,
      estimateSessionId: null,
      note: input.note?.trim() || null,
      setAt: ctx.now,
    });
    return { ok: true };
  });
}
