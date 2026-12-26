// Dismiss Today's backup reminder (FR-12.8, AC-45): it stays away for 30 days.
import type { Db } from '@/data/db';
import { repositories } from '@/data/repositories';

import { exclusive, type ServiceContext, type ServiceResult } from './context';

export function dismissBackupReminder(db: Db, ctx: ServiceContext): Promise<ServiceResult<never>> {
  return exclusive(db, async (tx) => {
    await repositories(tx).settings.update({ backupReminderDismissedAt: ctx.now });
    return { ok: true };
  });
}
