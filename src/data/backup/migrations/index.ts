// JSON-level backup migrators (DESIGN §5): entry n takes a file from schema version n + 1 to
// n + 2. Every schema migration ships with one, and a test checks that the counts match.
import type { BackupData } from '../format';
import { v1ToV2 } from './v1_to_v2';
import { v2ToV3 } from './v2_to_v3';
import { v3ToV4 } from './v3_to_v4';

export const BACKUP_MIGRATORS: readonly ((data: BackupData) => BackupData)[] = [
  v1ToV2,
  v2ToV3,
  v3ToV4,
];

export function migrateBackup(data: BackupData, fromVersion: number): BackupData {
  return BACKUP_MIGRATORS.slice(fromVersion - 1).reduce((d, step) => step(d), data);
}
