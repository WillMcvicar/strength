// Edit a skill (FR-1.3, FR-1.6, FR-1.10, DESIGN §7.13, D-16, D-49). A built-in skill changes
// only its increments. A custom skill's tracking type and load convention lock once it has a
// logged set, and while a draft or running plan uses it; logged exercises keep their snapshots.
import { skillChange, type SkillDraft } from '@/core/skills';
import type { Db } from '@/data/db';
import { repositories } from '@/data/repositories';

import { exclusive, type ServiceContext, type ServiceResult } from './context';
import { nameClash, type CreateSkillError, type NameClash } from './createSkill';

export type UpdateSkillError = 'not_found' | 'locked' | CreateSkillError;

// No reconcile: loads and increments are derived when read, so no plan state changes.
export function updateSkill(
  db: Db,
  input: { skillId: string; changes: Partial<SkillDraft> },
  ctx: ServiceContext,
): Promise<ServiceResult<Exclude<UpdateSkillError, NameClash['reason']>> | NameClash> {
  return exclusive(db, async (tx) => {
    const r = repositories(tx);
    const skill = await r.skills.get(input.skillId);
    if (!skill) return { ok: false, reason: 'not_found' };

    const usage = {
      logged: await r.sessions.hasLoggedSets(skill.id),
      planNames: await r.blueprints.openPlanNamesUsingSkill(skill.id),
    };
    const change = skillChange(skill, input.changes, usage);
    if (!change.ok) return change;
    if (Object.keys(change.patch).length === 0) return { ok: true };
    if (change.patch.name !== undefined) {
      const clash = await nameClash(r, change.patch.name, skill.id);
      if (clash) return clash;
    }

    await r.skills.update(skill.id, { ...change.patch, updatedAt: ctx.now });
    return { ok: true };
  });
}
