// 0001_plan_single_active only adds an index, so the rows don't change.
import type { BackupData } from '../format';

export const v1ToV2 = (data: BackupData): BackupData => data;
