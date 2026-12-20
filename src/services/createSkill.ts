// Create a custom skill (FR-1.3, DESIGN §7.13, D-49). Names are unique, compared without case or
// extra spaces, archived skills included, so pickers never show two of the same name.
import { nameKey, skillProblems, tidySkill, type SkillDraft } from '@/core/skills';
import type { Db } from '@/data/db';
import { repositories, type Repositories } from '@/data/repositories';

import { exclusive, type ServiceContext, type ServiceResult } from './context';

export type SkillNameError = 'name_taken' | 'name_archived';
export type CreateSkillError = 'bad_name' | 'bad_increment' | SkillNameError;
/** Another skill has the name: `name` is that skill's, as stored, so the message can name it. */
export interface NameClash {
  ok: false;
  reason: SkillNameError;
  name: string;
}

/** Whether another skill already has this name, and whether that one is archived (D-49). */
export async function nameClash(
  r: Repositories,
  name: string,
  exceptId: string | null = null,
): Promise<NameClash | null> {
  const key = nameKey(name);
  const clash = (await r.skills.search({ includeArchived: true })).find(
    (s) => s.id !== exceptId && nameKey(s.name) === key,
  );
  if (!clash) return null;
  return {
    ok: false,
    reason: clash.isArchived ? 'name_archived' : 'name_taken',
    name: clash.name,
  };
}

// No reconcile: a new skill changes no plan.
export function createSkill(
  db: Db,
  input: SkillDraft,
  ctx: ServiceContext,
): Promise<ServiceResult<'bad_name' | 'bad_increment', { skillId: string }> | NameClash> {
  return exclusive(db, async (tx) => {
    const r = repositories(tx);
    const skill = tidySkill(input);
    const problems = skillProblems(skill);
    if (problems.includes('name')) return { ok: false, reason: 'bad_name' };
    if (problems.includes('increment')) return { ok: false, reason: 'bad_increment' };
    const clash = await nameClash(r, skill.name);
    if (clash) return clash;

    const skillId = ctx.newId();
    await r.skills.insert({
      id: skillId,
      ...skill,
      isCustom: true,
      isArchived: false,
      createdAt: ctx.now,
      updatedAt: ctx.now,
    });
    return { ok: true, skillId };
  });
}
