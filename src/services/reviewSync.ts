// Keeping reviews current (DESIGN §3.11, D-21): `reconcile` creates the reviews that are due and
// then refreshes every pending one, oldest first; opening a review refreshes it too. A pending
// review whose cycle is no longer finished is withdrawn (or, for the Final Review, whose program
// has been reopened). Completed reviews are never touched.
import {
  cycleKey,
  cycleReviewsDue,
  finalCycleOf,
  finalReviewBasis,
  incrementFor,
  isCycleResolved,
  oneRmForCycle,
  planCycles,
  programEnded,
  reviewOrder,
  reviewReference,
  ruleFor,
  suggest,
  type CycleReview,
  type CycleReviewItem,
  type IncreaseRule,
  type Phase,
  type Plan,
  type PlanCycle,
  type PlannedWorkout,
  type ReviewSet,
  type Settings,
  type Skill,
  type Suggestion,
} from '@/core';
import type { Repositories } from '@/data/repositories';

import type { ServiceContext } from './context';

/** Everything a review's figures are computed from, read once per sync. */
interface ReviewInputs {
  plan: Plan;
  phases: Phase[];
  workouts: PlannedWorkout[];
  inProgressIds: Set<string>;
  rules: IncreaseRule[];
  settings: Settings;
  skills: Map<string, Skill>;
  starting: Map<string, number | null>;
  oneRmRows: Map<
    string,
    { oneRmKg: number; effectiveFromWeekIndex: number | null; setAt: string }[]
  >;
}

async function readInputs(r: Repositories, plan: Plan): Promise<ReviewInputs> {
  const [phases, workouts, inProgress, rules, settings, planSkills, history] = await Promise.all([
    r.blueprints.phasesOfPlan(plan.id),
    r.plannedWorkouts.listByPlan(plan.id),
    r.sessions.inProgress(),
    r.blueprints.increaseRulesOfPlan(plan.id),
    r.settings.get(),
    r.plans.skills(plan.id),
    r.oneRepMax.listByPlan(plan.id),
  ]);
  const skills = new Map(
    (await r.skills.getMany(planSkills.map((s) => s.skillId))).map((s) => [s.id, s]),
  );
  const oneRmRows: ReviewInputs['oneRmRows'] = new Map();
  for (const row of history) {
    oneRmRows.set(row.skillId, [...(oneRmRows.get(row.skillId) ?? []), row]);
  }
  return {
    plan,
    phases,
    workouts,
    inProgressIds: new Set(inProgress?.plannedWorkoutId ? [inProgress.plannedWorkoutId] : []),
    rules,
    settings,
    skills,
    starting: new Map(planSkills.map((s) => [s.skillId, s.startingOneRmKg])),
    oneRmRows,
  };
}

/** Creates the reviews now due (§2.5 steps 1–2), then refreshes or withdraws pending ones. */
export async function syncReviewsTx(
  r: Repositories,
  ctx: ServiceContext,
  plan: Plan,
): Promise<void> {
  const inputs = await readInputs(r, plan);
  const existing = await r.reviews.listByPlan(plan.id);
  const keys = new Set(existing.filter((v) => v.kind === 'cycle').map((v) => cycleKey(v)));

  const pending = (kind: CycleReview['kind'], cycle: PlanCycle | null): CycleReview => ({
    id: ctx.newId(),
    planId: plan.id,
    kind,
    cycleGroupId: cycle?.cycleGroupId ?? null,
    phaseCycleIndex: cycle?.phaseCycleIndex ?? null,
    status: 'pending',
    sessionsCompleted: 0,
    sessionsPlanned: 0,
    createdAt: ctx.now,
    completedAt: null,
  });
  const due = cycleReviewsDue({
    phases: inputs.phases,
    workouts: inputs.workouts,
    today: ctx.today,
    inProgressIds: inputs.inProgressIds,
    existing: keys,
  });
  for (const cycle of due) await r.reviews.insert(pending('cycle', cycle));
  // FR-3.9, FR-4.14: the Final Review opens once every workout is resolved.
  const ended = programEnded(inputs.workouts, ctx.today, inputs.inProgressIds);
  if (ended && !existing.some((v) => v.kind === 'final')) {
    await r.reviews.insert(pending('final', null));
  }
  await refreshTx(r, ctx, inputs);
}

/** Refreshes or withdraws the pending reviews of a plan, whatever its status (§8.3 "opened"). */
export async function refreshReviewsTx(
  r: Repositories,
  ctx: ServiceContext,
  plan: Plan,
): Promise<void> {
  await refreshTx(r, ctx, await readInputs(r, plan));
}

async function refreshTx(r: Repositories, ctx: ServiceContext, inputs: ReviewInputs) {
  const reviews = reviewOrder(await r.reviews.listByPlan(inputs.plan.id), inputs.workouts);
  const planned = planCycles(inputs.workouts);
  const cycles = new Map(planned.map((c) => [cycleKey(c), c]));
  const final = finalCycleOf(planned);
  const ended = programEnded(inputs.workouts, ctx.today, inputs.inProgressIds);
  for (const review of reviews) {
    if (review.kind === 'final') {
      if (!ended) await r.reviews.delete(review.id);
      else await refreshFinal(r, ctx, inputs, review);
      continue;
    }
    const cycle = cycles.get(cycleKey(review));
    // The cycle that ends the program never has one: the Final Review replaces it (D-5). A
    // builder edit that removes the later workouts can make an earlier cycle the last (C-5).
    if (
      !cycle ||
      cycle === final ||
      !isCycleResolved(cycle.workouts, ctx.today, inputs.inProgressIds)
    ) {
      await r.reviews.delete(review.id);
      continue;
    }
    const group = inputs.phases.find((p) => p.id === cycle.cycleGroupId);
    const sets = await r.sessions.cycleSets(
      inputs.plan.id,
      cycle.cycleGroupId,
      cycle.phaseCycleIndex,
    );
    await write(r, ctx, inputs, review, {
      counts: counts(cycle.workouts),
      firstWeek: cycle.firstWeek,
      sets,
      referenceSets: sets,
      rulePhase: group ?? null,
    });
  }
}

async function refreshFinal(
  r: Repositories,
  ctx: ServiceContext,
  inputs: ReviewInputs,
  review: CycleReview,
): Promise<void> {
  const basis = finalReviewBasis(inputs.phases, inputs.workouts);
  const setsOf = (c: PlanCycle | null) =>
    c ? r.sessions.cycleSets(inputs.plan.id, c.cycleGroupId, c.phaseCycleIndex) : [];
  const sets = await setsOf(basis.finalCycle);
  const referenceSets =
    basis.referenceCycle === basis.finalCycle ? sets : await setsOf(basis.referenceCycle);
  await write(r, ctx, inputs, review, {
    // The Final Review counts the whole program's sessions.
    counts: counts(inputs.workouts),
    firstWeek: basis.finalCycle?.firstWeek ?? 1,
    sets,
    referenceSets,
    rulePhase: inputs.phases.find((p) => p.id === basis.rulePhaseId) ?? null,
  });
}

const counts = (workouts: readonly PlannedWorkout[]) => ({
  sessionsCompleted: workouts.filter((w) => w.status === 'completed').length,
  sessionsPlanned: workouts.length,
});

interface Figures {
  counts: { sessionsCompleted: number; sessionsPlanned: number };
  /** The cycle's first week: its 1RMs are the "current" values (C-9, D-6). */
  firstWeek: number;
  sets: ReviewSet[];
  referenceSets: ReviewSet[];
  /** The phase whose rule suggests; null suggests nothing (D-22). */
  rulePhase: Phase | null;
}

/** Writes a review's figures, only where they changed, so reconcile stays idempotent. */
async function write(
  r: Repositories,
  ctx: ServiceContext,
  inputs: ReviewInputs,
  review: CycleReview,
  f: Figures,
): Promise<void> {
  if (
    review.sessionsCompleted !== f.counts.sessionsCompleted ||
    review.sessionsPlanned !== f.counts.sessionsPlanned
  ) {
    await r.reviews.update(review.id, f.counts);
  }
  const before = await r.reviews.items(review.id);
  const ids = new Map(before.map((i) => [i.skillId, i.id]));
  const unit = inputs.settings.unit;
  const items: CycleReviewItem[] = [];
  // In code-point order, as SQLite returns the stored items, so `sameItems` compares like for like.
  for (const [skillId, skill] of [...inputs.skills].sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  )) {
    const current = oneRmForCycle(
      inputs.oneRmRows.get(skillId) ?? [],
      inputs.starting.get(skillId) ?? null,
      f.firstWeek,
    );
    if (current === null) continue;
    const inc = incrementFor(skill, inputs.settings, unit);
    const mine = (sets: ReviewSet[]) => sets.filter((s) => s.skillId === skillId);
    const suggestion: Suggestion = f.rulePhase
      ? suggest(ruleFor(f.rulePhase, inputs.rules, skillId), mine(f.sets), current, unit, inc)
      : { suggestedKg: null, source: 'none', isFallback: false, sourceSetId: null };
    const reference = reviewReference(mine(f.referenceSets), unit, inc);
    items.push({
      id: ids.get(skillId) ?? ctx.newId(),
      cycleReviewId: review.id,
      skillId,
      previousOneRmKg: current,
      suggestedOneRmKg: suggestion.suggestedKg,
      referenceE1rmKg: reference.referenceE1rmKg,
      heaviestSingleKg: reference.heaviestSingleKg,
      suggestionSource: suggestion.source,
      isFallback: suggestion.isFallback,
      sourceSetLogId: suggestion.sourceSetId,
      confirmedOneRmKg: null,
      decision: null,
    });
  }
  if (!sameItems(before, items)) await r.reviews.replaceItems(review.id, items);
}

function sameItems(a: readonly CycleReviewItem[], b: readonly CycleReviewItem[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((item, i) => {
    const other = b[i]!;
    return (Object.keys(item) as (keyof CycleReviewItem)[]).every((k) => item[k] === other[k]);
  });
}
