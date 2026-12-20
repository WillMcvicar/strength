// Archive or unarchive a skill (FR-1.3, FR-1.5, DESIGN §7.13). An archived skill is hidden from
// pickers only: history, PRs and the plans that already use it keep it.
import type { Db } from '@/data/db';
import { repositories } from '@/data/repositories';

import { exclusive, type ServiceContext, type ServiceResult } from './context';

// No reconcile: archiving changes no plan.
export function archiveSkill(
  db: Db,
  input: { skillId: string; archived: boolean },
  ctx: ServiceContext,
): Promise<ServiceResult<'not_found'>> {
  return exclusive(db, async (tx) => {
    const r = repositories(tx);
    const skill = await r.skills.get(input.skillId);
    if (!skill) return { ok: false, reason: 'not_found' };
    if (skill.isArchived !== input.archived) {
      await r.skills.update(skill.id, { isArchived: input.archived, updatedAt: ctx.now });
    }
    return { ok: true };
  });
}
