// Import a backup (FR-12.7, NFR-4, AC-41, AC-69, DESIGN §5, D-25, D-50). `readBackup` checks the
// file and gives the summary to confirm; `importBackup` then saves the current data, replaces it
// and reconciles, in one transaction: any failure leaves the current data as it was.
import type { LocalDate } from '@/core';
import type { Db } from '@/data/db';
import type { Backup } from '@/data/backup/format';
import { parseBackup, type BackupProblem } from '@/data/backup/parse';
import { replaceUserRows } from '@/data/backup/rows';
import { repositories } from '@/data/repositories';

import { exclusive, type ServiceContext, type ServiceResult } from './context';
import { buildBackup, type BackupFile } from './exportBackup';
import { reconcileTx } from './reconcile';

export type { Backup, BackupProblem };

/** "3 plans, 142 sessions, last session 12 Sep" (DESIGN §5). */
export interface BackupSummary {
  exportedAt: string;
  plans: number;
  sessions: number;
  lastSession: LocalDate | null;
}

export type ReadBackupResult = ServiceResult<
  BackupProblem,
  { backup: Backup; summary: BackupSummary }
>;

export function readBackup(text: string): ReadBackupResult {
  const parsed = parseBackup(text);
  if (!parsed.ok) return parsed;
  const { backup } = parsed;
  const dates = backup.data.session!.map((s) => s.local_date as LocalDate).sort();
  return {
    ok: true,
    backup,
    summary: {
      exportedAt: backup.exportedAt,
      plans: backup.data.plan!.length,
      sessions: dates.length,
      lastSession: dates.at(-1) ?? null,
    },
  };
}

export interface ImportBackupInput {
  backup: Backup;
  appVersion: string;
  /** Stores the backup of the current data. If it throws, nothing is imported. */
  saveCurrent: (file: BackupFile) => Promise<void>;
}

export type ImportBackupResult = ServiceResult<'save_failed' | 'damaged'>;

export async function importBackup(
  db: Db,
  input: ImportBackupInput,
  ctx: ServiceContext,
): Promise<ImportBackupResult> {
  let saved = false;
  try {
    return await exclusive(db, async (tx) => {
      const r = repositories(tx);
      const before = await r.settings.get();
      await input.saveCurrent(await buildBackup(tx, input.appVersion, ctx));
      saved = true;

      await replaceUserRows(tx, input.backup.data);
      const restored = await r.settings.get();
      await r.settings.update({
        // The file itself is the latest export of this data.
        lastExportAt: input.backup.exportedAt,
        // FR-5.3: the disclaimer and onboarding never come back once done on this phone.
        disclaimerAckAt: restored.disclaimerAckAt ?? before.disclaimerAckAt,
        onboardingCompletedAt: restored.onboardingCompletedAt ?? before.onboardingCompletedAt,
      });
      await reconcileTx(r, ctx);
      return { ok: true };
    });
  } catch {
    // Rolled back: a CHECK, a key or a broken link in the file, or the save itself.
    return { ok: false, reason: saved ? 'damaged' : 'save_failed' };
  }
}
