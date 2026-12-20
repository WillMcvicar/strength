// The skill editor (FR-1.3, FR-1.6, FR-1.9, FR-1.10, DESIGN §7.13, D-16, D-49): a skill's
// fields, which of them are locked and why, and the create, save and archive actions.
import { useCallback, useState } from 'react';

import { lockedFields, type LockReason, type SkillDraft, type SkillField } from '@/core/skills';
import type { Unit } from '@/core/types';
import type { Db } from '@/data/db';
import { repositories } from '@/data/repositories';
import { archiveSkill } from '@/services/archiveSkill';
import { createSkill, type CreateSkillError } from '@/services/createSkill';
import { updateSkill, type UpdateSkillError } from '@/services/updateSkill';

import { useDb } from './database';
import type { Outcome } from './schedule';
import { serviceContext } from './serviceContext';
import { useLiveQuery } from './useLiveQuery';

export interface SkillEditorView {
  skillId: string;
  draft: SkillDraft;
  custom: boolean;
  archived: boolean;
  locked: Partial<Record<SkillField, LockReason>>;
  /** Under the locked tracking fields: "Can’t change after logging" (§7.13). */
  trackingNote: string | null;
  /** At the top of a built-in skill: what can still change. */
  builtInNote: string | null;
  /** Whether it has logged sets, so its history has something to show. */
  logged: boolean;
  unit: Unit;
  /** The Settings increments an empty field falls back to (FR-12.4). */
  defaultIncrement: { kg: number; lb: number };
}

export type SkillEditorScreenView =
  | { status: 'loading' }
  | { status: 'failed'; error: Error }
  | { status: 'ready'; editor: SkillEditorView | null };

/**
 * "My plan", "My plan and Strength block" or "My plan, Strength block and Cut". Every new plan
 * starts as "My plan", so repeats are counted: "2 plans named My plan and Cut".
 */
function listed(names: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  const parts = [...counts].map(([name, n]) => (n === 1 ? name : `${n} plans named ${name}`));
  return parts.length <= 1
    ? (parts[0] ?? '')
    : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

function trackingNote(reason: LockReason | undefined, planNames: readonly string[]) {
  if (reason === 'logged')
    return 'Can’t change after logging. Past workouts keep how they were logged.';
  if (reason === 'in_plan') {
    const verb = planNames.length === 1 ? 'uses' : 'use';
    return `Can’t change while ${listed(planNames)} ${verb} it. Take it out of the plan’s workouts first.`;
  }
  return null;
}

export async function readSkillEditor(db: Db, skillId: string): Promise<SkillEditorView | null> {
  const r = repositories(db);
  const [skill, settings] = await Promise.all([r.skills.get(skillId), r.settings.get()]);
  if (!skill) return null;
  const [logged, planNames] = await Promise.all([
    r.sessions.hasLoggedSets(skillId),
    r.blueprints.openPlanNamesUsingSkill(skillId),
  ]);
  const locked = lockedFields(skill, { logged, planNames });
  const {
    name,
    muscleGroup,
    secondaryMuscles,
    equipment,
    trackingType,
    loadConvention,
    isUnilateral,
    isMainLift,
    loadIncrementKg,
    loadIncrementLb,
  } = skill;
  return {
    skillId,
    draft: {
      name,
      muscleGroup,
      secondaryMuscles,
      equipment,
      trackingType,
      loadConvention,
      isUnilateral,
      isMainLift,
      loadIncrementKg,
      loadIncrementLb,
    },
    custom: skill.isCustom,
    archived: skill.isArchived,
    locked,
    trackingNote: skill.isCustom ? trackingNote(locked.trackingType, planNames) : null,
    builtInNote: skill.isCustom
      ? null
      : 'A built-in exercise. You can change its load increments, or archive it.',
    logged,
    unit: settings.unit,
    defaultIncrement: { kg: settings.weightIncrementKg, lb: settings.weightIncrementLb },
  };
}

export function useSkillEditor(skillId: string): SkillEditorScreenView {
  const view = useLiveQuery((db) => readSkillEditor(db, skillId), [skillId]);
  if (view.status !== 'ready') return view;
  return { status: 'ready', editor: view.data };
}

/** The Settings unit and increments a new skill's form starts from. */
export interface NewSkillDefaults {
  unit: Unit;
  defaultIncrement: { kg: number; lb: number };
}

export function useNewSkillDefaults():
  | { status: 'loading' }
  | { status: 'failed'; error: Error }
  | { status: 'ready'; defaults: NewSkillDefaults } {
  const view = useLiveQuery(async (db) => {
    const settings = await repositories(db).settings.get();
    return {
      unit: settings.unit,
      defaultIncrement: { kg: settings.weightIncrementKg, lb: settings.weightIncrementLb },
    };
  }, []);
  if (view.status !== 'ready') return view;
  return { status: 'ready', defaults: view.data };
}

/**
 * Why a skill couldn't be saved, in plain words (DESIGN §6.6). `{name}` is the name of the skill
 * already there, as stored: "You already have Back squat." (D-49).
 */
export const SKILL_MESSAGES: Record<CreateSkillError | UpdateSkillError, string> = {
  bad_name: 'Give the exercise a name, up to 60 characters.',
  bad_increment: 'An increment must be more than 0, and at most 25 kg or 50 lb.',
  name_taken: 'You already have {name}.',
  name_archived: '{name} is archived. Unarchive it instead.',
  locked: 'That can’t change now. Close this and try again.',
  not_found: 'This exercise isn’t available.',
};

const message = (failure: { reason: CreateSkillError | UpdateSkillError; name?: string }) =>
  // A function, so a "$" in a name is never read as a replacement pattern.
  SKILL_MESSAGES[failure.reason].replace('{name}', () => failure.name ?? '');

export interface SkillActions {
  create: (draft: SkillDraft) => Promise<Outcome<{ skillId: string }>>;
  save: (skillId: string, changes: Partial<SkillDraft>) => Promise<Outcome>;
  archive: (skillId: string, archived: boolean) => Promise<Outcome>;
  busy: boolean;
}

export function useSkillActions(): SkillActions {
  const db = useDb();
  const [busy, setBusy] = useState(false);
  const track = useCallback(async <T>(task: () => Promise<T>): Promise<T> => {
    setBusy(true);
    try {
      return await task();
    } finally {
      setBusy(false);
    }
  }, []);

  const create = useCallback(
    (draft: SkillDraft) =>
      track(async (): Promise<Outcome<{ skillId: string }>> => {
        const result = await createSkill(db, draft, serviceContext());
        return result.ok ? result : { ok: false, message: message(result) };
      }),
    [db, track],
  );
  const save = useCallback(
    (skillId: string, changes: Partial<SkillDraft>) =>
      track(async (): Promise<Outcome> => {
        const result = await updateSkill(db, { skillId, changes }, serviceContext());
        return result.ok ? result : { ok: false, message: message(result) };
      }),
    [db, track],
  );
  const archive = useCallback(
    (skillId: string, archived: boolean) =>
      track(async (): Promise<Outcome> => {
        const result = await archiveSkill(db, { skillId, archived }, serviceContext());
        return result.ok ? result : { ok: false, message: SKILL_MESSAGES.not_found };
      }),
    [db, track],
  );
  return { create, save, archive, busy };
}
