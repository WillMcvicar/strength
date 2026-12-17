// Open a review (DESIGN §3.11, §8.3, D-21): its figures are recalculated first, so they reflect
// every session logged, edited or deleted since. A review whose cycle is no longer finished is
// withdrawn, and the screen says so.
import type { Db } from '@/data/db';
import { repositories } from '@/data/repositories';

import { exclusive, type ServiceContext, type ServiceResult } from './context';
import { refreshReviewsTx } from './reviewSync';

export function openReview(
  db: Db,
  input: { reviewId: string },
  ctx: ServiceContext,
): Promise<ServiceResult<'not_found'>> {
  return exclusive(db, async (tx) => {
    const r = repositories(tx);
    const review = await r.reviews.get(input.reviewId);
    if (!review) return { ok: false, reason: 'not_found' };
    // Completed reviews are frozen (FR-3.8).
    if (review.status === 'pending') {
      await refreshReviewsTx(r, ctx, (await r.plans.get(review.planId))!);
      if (!(await r.reviews.get(review.id))) return { ok: false, reason: 'not_found' };
    }
    return { ok: true };
  });
}
