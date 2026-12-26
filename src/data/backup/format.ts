// The backup file's shape (DESIGN §5, FR-12.7).
import type { SqlValue } from '../db';

export const BACKUP_FORMAT = 'workout-planner-backup';

export type BackupRow = Record<string, SqlValue>;
/** Rows by table name, with the §4 column names. */
export type BackupData = Record<string, BackupRow[]>;

export interface Backup {
  format: typeof BACKUP_FORMAT;
  schemaVersion: number;
  seedVersion: number;
  appVersion: string;
  exportedAt: string;
  data: BackupData;
}

/** For the migrators: gives every row of `table` a column it didn't have yet. */
export function addColumn(
  data: BackupData,
  table: string,
  column: string,
  value: SqlValue,
): BackupData {
  const rows = data[table] ?? [];
  return { ...data, [table]: rows.map((row) => ({ ...row, [column]: value })) };
}
