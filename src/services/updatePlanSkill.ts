// A plan's own 1RM and TM % for one lift, from Plan Detail's 1RM & training max section
// (DESIGN §7.9, §4.4 `updatePlanSkill`; FR-3.3b, FR-3.4, D-48).
//
// Until the plan's first session is logged, both can be corrected: the plan's starting 1RM and
// its 'plan_setup' history row (week 1) change together. After that, 1RMs change only through
// reviews, with one exception: a lift with no 1RM yet (added after the start) can be given one,
// which counts from the first week of the current cycle, so the cycle's TM stays one value.
import { startedWeek } from '@/core/schedule/edits';
import { cycleFirstWeek } from '@/core/schedule/generate';
import type { Db } from '@/data/db';
import { repositories } from '@/data/repositories';

import { rulesOpen } from './blueprintAccess';
import { exclusive, type ServiceContext, type ServiceResult } from './context';
import { reconcileTx } from './reconcile';

export interface UpdatePlanSkillInput {
  planId: string;
  skillId: string;
  oneRmKg?: number;
  /** The lift's TM %; null uses the plan's. */
  tmPercent?: number | null;
}

export type UpdatePlanSkillError = 'not_found' | 'plan_ended' | 'locked' | 'bad_value';

const goodTm = (p: number | null | undefined) =>
  p === undefined || p === null || (Number.isFinite(p) && p >= 0.5 && p <= 1);

export function updatePlanSkill(
  db: Db,
  input: UpdatePlanSkillInput,
  ctx: ServiceContext,
): Promise<ServiceResult<UpdatePlanSkillError>> {
  return exclusive(db, async (tx) => {
    const r = repositories(tx);
    const plan = await r.plans.get(input.planId);
    if (!plan) return { ok: false, reason: 'not_found' };
    if (plan.status === 'completed' || plan.status === 'abandoned') {
      return { ok: false, reason: 'plan_ended' };
    }
    const planSkill = (await r.plans.skills(plan.id)).find((s) => s.skillId === input.skillId);
    if (!planSkill) return { ok: false, reason: 'not_found' };
    const { oneRmKg, tmPercent } = input;
    if (
      (oneRmKg !== undefined && !(Number.isFinite(oneRmKg) && oneRmKg > 0)) ||
      !goodTm(tmPercent)
    ) {
      return { ok: false, reason: 'bad_value' };
    }
    const history = (await r.oneRepMax.listByPlan(plan.id)).filter(
      (h) => h.skillId === input.skillId,
    );
    const row = (effectiveFromWeekIndex: number, kg: number) => ({
      id: ctx.newId(),
      skillId: input.skillId,
      oneRmKg: kg,
      source: 'plan_setup' as const,
      planId: plan.id,
      effectiveFromWeekIndex,
      cycleReviewId: null,
      estimateSessionId: null,
      note: null,
      setAt: ctx.now,
    });

    if (!(await rulesOpen(r, plan))) {
      const hasOneRm = planSkill.startingOneRmKg !== null || history.length > 0;
      if (hasOneRm || oneRmKg === undefined || tmPercent !== undefined) {
        return { ok: false, reason: 'locked' };
      }
      const workouts = await r.plannedWorkouts.listByPlan(plan.id);
      const phases = await r.blueprints.phasesOfPlan(plan.id);
      const week = Math.max(1, startedWeek(workouts, ctx.today));
      await r.oneRepMax.insert(row(cycleFirstWeek(phases, week), oneRmKg));
      await r.plans.update(plan.id, { updatedAt: ctx.now });
      await reconcileTx(r, ctx);
      return { ok: true };
    }

    await r.plans.updateSkill(planSkill.id, {
      ...(oneRmKg !== undefined && { startingOneRmKg: oneRmKg }),
      ...(tmPercent !== undefined && { tmPercent }),
    });
    // A draft writes no history: startPlan records the 1RMs setup confirms (C-13).
    if (plan.status !== 'draft' && oneRmKg !== undefined) {
      const own = history.find((h) => h.source === 'plan_setup' && h.effectiveFromWeekIndex === 1);
      if (own) await r.oneRepMax.update(own.id, { oneRmKg, setAt: ctx.now });
      else await r.oneRepMax.insert(row(1, oneRmKg));
    }
    await r.plans.update(plan.id, { updatedAt: ctx.now });
    return { ok: true };
  });
}
