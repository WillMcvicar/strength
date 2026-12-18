// Which lifts a plan needs 1RMs for (FR-3.2, FR-3.3), kept in step with its blueprint. The
// `plan_skill` rows hold each lift's starting 1RM and TM% override; reviews, Today and the
// session read them, so a lift added in the builder needs one (D-48).
import { needsOneRm } from '@/core/builder';
import type { Phase, Plan } from '@/core/types';
import type { Repositories } from '@/data/repositories';

import type { ServiceContext } from './context';

/** The skills whose loads come from a training max, warm-ups included (FR-3.2, FR-3.3). */
export async function percentBasedSkills(
  r: Repositories,
  phases: readonly Phase[],
): Promise<Set<string>> {
  const skills = new Set<string>();
  for (const phase of phases) {
    const blueprint = await r.blueprints.loadBlueprint(phase.id);
    for (const w of blueprint?.workouts ?? []) {
      for (const e of w.exercises) if (needsOneRm(e.sets)) skills.add(e.exercise.skillId);
    }
  }
  return skills;
}

/**
 * Gives each %-based lift a `plan_skill` row, pre-filled with its current 1RM (FR-3.3). A draft
 * also drops the rows of lifts it no longer has, so setup doesn't ask for them. A running plan
 * keeps them: its reviews and history may already refer to the lift.
 */
export async function syncPlanSkills(
  r: Repositories,
  plan: Plan,
  ctx: ServiceContext,
): Promise<void> {
  const wanted = await percentBasedSkills(r, await r.blueprints.phasesOfPlan(plan.id));
  const rows = await r.plans.skills(plan.id);
  const have = new Set(rows.map((ps) => ps.skillId));
  const missing = [...wanted].filter((id) => !have.has(id)).sort();
  const current = await r.oneRepMax.latestBySkill(missing);
  for (const skillId of missing) {
    await r.plans.insertSkill({
      id: ctx.newId(),
      planId: plan.id,
      skillId,
      tmPercent: null,
      startingOneRmKg: current.get(skillId)?.oneRmKg ?? null,
    });
  }
  if (plan.status !== 'draft') return;
  for (const ps of rows) if (!wanted.has(ps.skillId)) await r.plans.deleteSkill(ps.id);
}
