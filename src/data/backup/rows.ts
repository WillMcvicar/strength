// Reads and replaces the user's rows for a backup (DESIGN §5, D-25). Both run inside the caller's
// exclusive transaction, so an export is one consistent snapshot and an import is all or nothing.
import type { Db } from '../db';
import type { BackupData, BackupRow } from './format';
import {
  BACKUP_TABLES,
  BUILTIN_SKILL,
  BUILTIN_SKILL_COLUMNS,
  columnsOf,
  type BackupTable,
} from './tables';

const filter = (t: BackupTable) => (t.where ? ` WHERE ${t.where}` : '');

export async function readUserRows(tx: Db): Promise<BackupData> {
  const data: BackupData = {};
  for (const t of BACKUP_TABLES) {
    data[t.name] = await tx.getAllAsync<BackupRow>(
      `SELECT ${columnsOf(t).join(', ')} FROM ${t.name}${filter(t)} ORDER BY rowid`,
    );
  }
  data[BUILTIN_SKILL] = await tx.getAllAsync<BackupRow>(
    `SELECT ${BUILTIN_SKILL_COLUMNS.join(', ')} FROM skill WHERE is_custom = 0 ORDER BY id`,
  );
  return data;
}

/** SQLite's lowest default limit on bound values in one statement is 999. */
const MAX_BOUND = 900;

/**
 * Deletes every user row and inserts `data`, which `parseBackup` has already checked. Foreign keys
 * are deferred, because some tables refer to each other (D-25), then checked before returning.
 */
export async function replaceUserRows(tx: Db, data: BackupData): Promise<void> {
  await tx.execAsync('PRAGMA defer_foreign_keys = ON');
  // Children first: a `where` looks at the parents.
  for (const t of [...BACKUP_TABLES].reverse()) {
    await tx.runAsync(`DELETE FROM ${t.name}${filter(t)}`);
  }
  for (const t of BACKUP_TABLES) {
    const columns = columnsOf(t);
    const rows = data[t.name] ?? [];
    const perInsert = Math.floor(MAX_BOUND / columns.length);
    const row = `(${columns.map(() => '?').join(', ')})`;
    for (let i = 0; i < rows.length; i += perInsert) {
      const batch = rows.slice(i, i + perInsert);
      await tx.runAsync(
        `INSERT INTO ${t.name} (${columns.join(', ')}) VALUES ${batch.map(() => row).join(', ')}`,
        batch.flatMap((r) => columns.map((c) => r[c] ?? null)),
      );
    }
  }
  // An exercise this version doesn't have is skipped; one the file doesn't list keeps its values.
  for (const s of data[BUILTIN_SKILL] ?? []) {
    await tx.runAsync(
      `UPDATE skill SET load_increment_kg = ?, load_increment_lb = ?, is_archived = ?
       WHERE id = ? AND is_custom = 0`,
      [s.load_increment_kg!, s.load_increment_lb!, s.is_archived!, s.id!],
    );
  }
  const broken = await tx.getAllAsync('PRAGMA foreign_key_check');
  if (broken.length > 0) throw new Error(`The backup has ${broken.length} broken links.`);
}
