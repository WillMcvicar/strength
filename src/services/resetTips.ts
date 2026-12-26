// "Show all tips again" (FR-6.2, DESIGN §7.14): every one-time tip counts as unseen, and tips are on.
import type { Db } from '@/data/db';
import { repositories } from '@/data/repositories';

import { exclusive, type ServiceContext, type ServiceResult } from './context';

export function resetTips(db: Db, _ctx: ServiceContext): Promise<ServiceResult<never>> {
  return exclusive(db, async (tx) => {
    await repositories(tx).settings.update({ seenTips: [], tipsEnabled: true });
    return { ok: true };
  });
}
