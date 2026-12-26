// Reads a backup file (DESIGN §5, NFR-4, D-25): parse → check the format → reject a newer schema
// or seed → migrate older versions → validate. Nothing is written here.
import { z } from 'zod';

import bundle from '../migrations/migrations';
import { SEED_VERSION } from '../seed';
import { BACKUP_FORMAT, type Backup, type BackupData } from './format';
import { migrateBackup } from './migrations';
import { dataSchema } from './tables';

/** The number of migrations: the same figure `migrate` stores as `schema_version` (§4.6). */
export const SCHEMA_VERSION = bundle.journal.entries.length;

export type BackupProblem = 'not_a_backup' | 'newer_version' | 'damaged';
export type ParsedBackup = { ok: true; backup: Backup } | { ok: false; reason: BackupProblem };

const header = z.object({
  format: z.literal(BACKUP_FORMAT),
  schemaVersion: z.int().min(1),
  seedVersion: z.int().min(1),
});
const envelope = header.extend({
  appVersion: z.string(),
  exportedAt: z.iso.datetime(),
  data: z.record(
    z.string(),
    z.array(z.record(z.string(), z.union([z.string(), z.number(), z.null()]))),
  ),
});

export function parseBackup(text: string): ParsedBackup {
  let raw: unknown;
  try {
    // Some editors and file providers add a byte-order mark.
    raw = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return { ok: false, reason: 'not_a_backup' };
  }
  const head = header.safeParse(raw);
  if (!head.success) return { ok: false, reason: 'not_a_backup' };
  // Checked before the contents, which a newer version may have changed.
  if (head.data.schemaVersion > SCHEMA_VERSION || head.data.seedVersion > SEED_VERSION) {
    return { ok: false, reason: 'newer_version' };
  }
  const file = envelope.safeParse(raw);
  if (!file.success) return { ok: false, reason: 'damaged' };
  const data = dataSchema.safeParse(migrateBackup(file.data.data, file.data.schemaVersion));
  if (!data.success) return { ok: false, reason: 'damaged' };
  return {
    ok: true,
    backup: { ...file.data, schemaVersion: SCHEMA_VERSION, data: data.data as BackupData },
  };
}
