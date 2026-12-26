// 0003_dp_reverted_increase adds double_progression_state.reverted_increase_session_id (D-44).
import { addColumn, type BackupData } from '../format';

export const v3ToV4 = (data: BackupData): BackupData =>
  addColumn(data, 'double_progression_state', 'reverted_increase_session_id', null);
