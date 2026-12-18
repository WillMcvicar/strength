// Cycle Reviews and the Final Review (FR-3.8, FR-3.9, DESIGN §4.3): a review per cycle or program
// end, and an item per %-based skill. Pending reviews are refreshed in place (D-21); completed
// ones are never written again.
import { and, asc, eq, inArray } from 'drizzle-orm';

import type { CycleReview, CycleReviewItem } from '@/core/types';

import type { Orm } from '../orm';
import { cycleReview, cycleReviewItem } from '../schema';

export type CycleReviewPatch = Partial<
  Pick<CycleReview, 'status' | 'sessionsCompleted' | 'sessionsPlanned' | 'completedAt'>
>;
export type CycleReviewItemPatch = Partial<Pick<CycleReviewItem, 'confirmedOneRmKg' | 'decision'>>;

export function reviewRepository(o: Orm) {
  return {
    async get(id: string): Promise<CycleReview | null> {
      return (await o.query.cycleReview.findFirst({ where: eq(cycleReview.id, id) })) ?? null;
    },

    /** Every review of a plan, pending and completed, in the order they were created. */
    async listByPlan(planId: string): Promise<CycleReview[]> {
      return o
        .select()
        .from(cycleReview)
        .where(eq(cycleReview.planId, planId))
        .orderBy(asc(cycleReview.createdAt), asc(cycleReview.id));
    },

    /** Pending reviews of any of these plans. */
    async pendingOf(planIds: readonly string[]): Promise<CycleReview[]> {
      if (planIds.length === 0) return [];
      return o
        .select()
        .from(cycleReview)
        .where(and(inArray(cycleReview.planId, [...planIds]), eq(cycleReview.status, 'pending')))
        .orderBy(asc(cycleReview.createdAt), asc(cycleReview.id));
    },

    async insert(row: CycleReview): Promise<void> {
      await o.insert(cycleReview).values(row);
    },

    async update(id: string, patch: CycleReviewPatch): Promise<void> {
      await o.update(cycleReview).set(patch).where(eq(cycleReview.id, id));
    },

    /** Withdraws a pending review; its items go with it (ON DELETE CASCADE). */
    async delete(id: string): Promise<void> {
      await o.delete(cycleReview).where(eq(cycleReview.id, id));
    },

    async items(reviewId: string): Promise<CycleReviewItem[]> {
      return o
        .select()
        .from(cycleReviewItem)
        .where(eq(cycleReviewItem.cycleReviewId, reviewId))
        .orderBy(asc(cycleReviewItem.skillId));
    },

    /** A pending review's figures, recalculated (D-21): its items are replaced. */
    async replaceItems(reviewId: string, rows: readonly CycleReviewItem[]): Promise<void> {
      await o.delete(cycleReviewItem).where(eq(cycleReviewItem.cycleReviewId, reviewId));
      if (rows.length > 0) await o.insert(cycleReviewItem).values([...rows]);
    },

    async updateItem(id: string, patch: CycleReviewItemPatch): Promise<void> {
      await o.update(cycleReviewItem).set(patch).where(eq(cycleReviewItem.id, id));
    },
  };
}
