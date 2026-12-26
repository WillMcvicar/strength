// 0002_slot_source adds cycle_slot.source_cycle_slot_id (D-30).
import { addColumn, type BackupData } from '../format';

export const v2ToV3 = (data: BackupData): BackupData =>
  addColumn(data, 'cycle_slot', 'source_cycle_slot_id', null);
