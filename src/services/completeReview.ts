// Complete a Cycle Review or the Final Review (FR-3.8, FR-3.9, DESIGN §3.11, §8.3): write a 1RM
// history row for each accepted or edited skill, effective from the week after the reviewed
// cycle, and mark the review completed. Reviews are completed oldest first (D-6). Sessions
// already logged keep their snapshotted loads, so a late review only changes unlogged ones (AC-16).
import { planCycles, reviewOrder, type CycleReviewItem } from '@/core';
import type { Db } from '@/data/db';
import { repositories } from '@/data/repositories';

import { exclusive, type ServiceContext, type ServiceResult } from './context';
import { reconcileTx } from './reconcile';
import { refreshReviewsTx } from './reviewSync';

/** A skill's decision; a skill left out is kept. */
export type ReviewChoice =
  { decision: 'accepted' } | { decision: 'edited'; oneRmKg: number } | { decision: 'kept' };

export interface CompleteReviewInput {
  reviewId: string;
  /** By skill id. */
  choices: Readonly<Record<string, ReviewChoice>>;
}

export type CompleteReviewError =
  'not_found' | 'not_pending' | 'not_oldest' | 'no_suggestion' | 'bad_value';

export function completeReview(
  db: Db,
  input: CompleteReviewInput,
  ctx: ServiceContext,
): Promise<ServiceResult<CompleteReviewError, { planEnded: boolean }>> {
  return exclusive(db, async (tx) => {
    const r = repositories(tx);
    const review = await r.reviews.get(input.reviewId);
    if (!review) return { ok: false, reason: 'not_found' };
    if (review.status !== 'pending') return { ok: false, reason: 'not_pending' };
    const plan = (await r.plans.get(review.planId))!;
    const workouts = await r.plannedWorkouts.listByPlan(plan.id);
    if (reviewOrder(await r.reviews.listByPlan(plan.id), workouts)[0]?.id !== review.id) {
      return { ok: false, reason: 'not_oldest' };
    }

    const items = await r.reviews.items(review.id);
    const confirmed = new Map<CycleReviewItem, number>();
    for (const item of items) {
      const choice = input.choices[item.skillId] ?? { decision: 'kept' };
      if (choice.decision === 'accepted') {
        if (item.suggestedOneRmKg === null) return { ok: false, reason: 'no_suggestion' };
        confirmed.set(item, item.suggestedOneRmKg);
      } else if (choice.decision === 'edited') {
        if (!Number.isFinite(choice.oneRmKg) || choice.oneRmKg <= 0) {
          return { ok: false, reason: 'bad_value' };
        }
        confirmed.set(item, choice.oneRmKg);
      }
    }

    // Effective from the first week after the reviewed cycle; the Final Review's, after the plan.
    const cycle = planCycles(workouts).find(
      (c) => c.cycleGroupId === review.cycleGroupId && c.phaseCycleIndex === review.phaseCycleIndex,
    );
    const lastWeek = cycle?.lastWeek ?? Math.max(0, ...workouts.map((w) => w.weekIndex));
    for (const item of items) {
      const value = confirmed.get(item);
      const decision = input.choices[item.skillId]?.decision ?? 'kept';
      await r.reviews.updateItem(item.id, { decision, confirmedOneRmKg: value ?? null });
      if (value === undefined) continue;
      await r.oneRepMax.insert({
        id: ctx.newId(),
        skillId: item.skillId,
        oneRmKg: value,
        source: 'cycle_review',
        planId: plan.id,
        effectiveFromWeekIndex: lastWeek + 1,
        cycleReviewId: review.id,
        estimateSessionId: null,
        note: null,
        setAt: ctx.now,
      });
    }
    await r.reviews.update(review.id, { status: 'completed', completedAt: ctx.now });

    // FR-4.14: completing the Final Review completes the plan; missed workouts stay missed.
    const planEnded = review.kind === 'final';
    if (planEnded && plan.status !== 'completed') {
      await r.plans.update(plan.id, {
        status: 'completed',
        endedAt: ctx.now,
        endedOn: ctx.today,
        updatedAt: ctx.now,
      });
    }
    // A later review takes this one's results as its current values (D-6), whatever the plan's
    // status: a plan that completed by itself can still have reviews waiting.
    await refreshReviewsTx(r, ctx, plan);
    await reconcileTx(r, ctx);
    return { ok: true, planEnded };
  });
}
