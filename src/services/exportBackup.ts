// Export all data (FR-12.7, NFR-4, DESIGN §5, §8.5). `exportBackup` builds the file; once it has
// been shared, `recordExport` stores the date Settings shows and the reminder counts from.
import type { Db } from '@/data/db';
import { BACKUP_FORMAT, type Backup } from '@/data/backup/format';
import { SCHEMA_VERSION } from '@/data/backup/parse';
import { readUserRows } from '@/data/backup/rows';
import { repositories } from '@/data/repositories';
import { SEED_VERSION } from '@/data/seed';

import { exclusive, type ServiceContext, type ServiceResult } from './context';

export interface BackupFile {
  name: string;
  json: string;
}

/** The current data as a backup file, inside the caller's transaction. */
export async function buildBackup(
  tx: Db,
  appVersion: string,
  ctx: ServiceContext,
): Promise<BackupFile> {
  const backup: Backup = {
    format: BACKUP_FORMAT,
    schemaVersion: SCHEMA_VERSION,
    seedVersion: SEED_VERSION,
    appVersion,
    exportedAt: ctx.now,
    data: await readUserRows(tx),
  };
  return { name: `workout-planner-backup-${ctx.today}.json`, json: JSON.stringify(backup) };
}

export function exportBackup(
  db: Db,
  input: { appVersion: string },
  ctx: ServiceContext,
): Promise<BackupFile> {
  return exclusive(db, (tx) => buildBackup(tx, input.appVersion, ctx));
}

export function recordExport(db: Db, ctx: ServiceContext): Promise<ServiceResult<never>> {
  return exclusive(db, async (tx) => {
    await repositories(tx).settings.update({ lastExportAt: ctx.now });
    return { ok: true };
  });
}
