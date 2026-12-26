// Change settings (FR-12.1–12.6, FR-6.2, DESIGN §7.14). Weights stay in kg whatever the unit
// (FR-12.1), and loads are worked out when read, so nothing else changes. The caller reschedules
// the workout reminder (§2.6).
import { settingsError, type SettingsError, type SettingsValues } from '@/core';
import type { Db } from '@/data/db';
import { repositories } from '@/data/repositories';

import { exclusive, type ServiceContext, type ServiceResult } from './context';

export type UpdateSettingsResult = ServiceResult<SettingsError>;

// No reconcile: this changes no plan state (DESIGN §2.5).
export function updateSettings(
  db: Db,
  values: SettingsValues,
  _ctx: ServiceContext,
): Promise<UpdateSettingsResult> {
  return exclusive(db, async (tx) => {
    const reason = settingsError(values);
    if (reason) return { ok: false, reason };
    if (Object.keys(values).length > 0) await repositories(tx).settings.update(values);
    return { ok: true };
  });
}
