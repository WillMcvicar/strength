// Build a plan from scratch (FR-2.4, DESIGN §7.10): a draft with one 12-week training phase and
// empty cycle weeks, which the builder fills in. Like a template copy (§8.1), the draft exists
// before Plan setup, so the builder and setup have a plan id to write to.
import { newTrainingPhase } from '@/core/builder';
import { DEFAULT_TM_PERCENT } from '@/core/loads';
import type { Db } from '@/data/db';
import { repositories } from '@/data/repositories';

import { exclusive, type ServiceContext } from './context';

export interface CreatePlanInput {
  /** Defaults to "My plan". */
  name?: string;
}

// No reconcile: a draft has no planned workouts, and reconcile skips drafts (DESIGN §2.5).
export function createPlan(
  db: Db,
  input: CreatePlanInput,
  ctx: ServiceContext,
): Promise<{ ok: true; planId: string }> {
  return exclusive(db, async (tx) => {
    const r = repositories(tx);
    const planId = ctx.newId();
    await r.plans.insert({
      id: planId,
      name: input.name?.trim() || 'My plan',
      description: '',
      sourceTemplateId: null,
      status: 'draft',
      startDate: null,
      defaultTmPercent: DEFAULT_TM_PERCENT,
      pausedOn: null,
      endedAt: null,
      endedOn: null,
      createdAt: ctx.now,
      updatedAt: ctx.now,
    });
    await r.blueprints.insertPhase(newTrainingPhase(ctx.newId(), planId));
    return { ok: true, planId };
  });
}
