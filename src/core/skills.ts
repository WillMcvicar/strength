// DESIGN §7.13 — the Skill Library's rules (FR-1.3–1.6, FR-1.8, FR-1.9, FR-1.10, D-16, D-49).
// Services check every create and edit here; the editor shows the same locks before it saves.
import { canBePercentBased } from './builder';
import type { MuscleGroup, Skill, TrackingType } from './types';

/** The fields a user can set on a skill. */
export type SkillDraft = Pick<
  Skill,
  | 'name'
  | 'muscleGroup'
  | 'secondaryMuscles'
  | 'equipment'
  | 'trackingType'
  | 'loadConvention'
  | 'isUnilateral'
  | 'isMainLift'
  | 'loadIncrementKg'
  | 'loadIncrementLb'
>;
export type SkillField = keyof SkillDraft;

export const SKILL_NAME_MAX = 60;
/** The largest per-skill increment (FR-1.6): a whole plate pair, well past any real step. */
export const MAX_INCREMENT = { kg: 25, lb: 50 } as const;

const FIELDS: readonly SkillField[] = [
  'name',
  'muscleGroup',
  'secondaryMuscles',
  'equipment',
  'trackingType',
  'loadConvention',
  'isUnilateral',
  'isMainLift',
  'loadIncrementKg',
  'loadIncrementLb',
];
const INCREMENTS: readonly SkillField[] = ['loadIncrementKg', 'loadIncrementLb'];
/** FR-1.10: what a logged exercise depends on, so it can't change once logged. */
const TRACKING: readonly SkillField[] = ['trackingType', 'loadConvention'];

/** Names compare without case or extra spaces: "Back  SQUAT" is "Back squat" (D-49). */
export function nameKey(name: string): string {
  return tidyName(name).toLowerCase();
}

const tidyName = (name: string) => name.trim().replace(/\s+/g, ' ');

/** FR-1.8: whether a skill logs a load, and so has a load convention and increments. */
export function logsLoad(trackingType: TrackingType): boolean {
  return trackingType === 'weight_reps' || trackingType === 'bodyweight_plus_load';
}

/** FR-1.9: whether a skill may be a main lift. A loadless skill counts as loaded in total. */
export function canBeMainLift(d: Pick<SkillDraft, 'trackingType' | 'loadConvention'>): boolean {
  const loadConvention = logsLoad(d.trackingType) ? d.loadConvention : 'total';
  return canBePercentBased({ trackingType: d.trackingType, loadConvention });
}

/** Secondary muscles without the primary or repeats, in the order picked (D-49). */
export function otherMuscles(
  muscles: readonly MuscleGroup[],
  primary: MuscleGroup | null,
): MuscleGroup[] {
  return [...new Set(muscles)].filter((m) => m !== primary);
}

/**
 * Puts a draft in its stored form: a tidy name, secondary muscles without the primary or repeats,
 * the total convention for a skill that logs no load (FR-1.8), and no main-lift flag where FR-1.9
 * doesn't allow one.
 */
export function tidySkill(d: SkillDraft): SkillDraft {
  return {
    ...d,
    name: tidyName(d.name),
    secondaryMuscles: otherMuscles(d.secondaryMuscles, d.muscleGroup),
    loadConvention: logsLoad(d.trackingType) ? d.loadConvention : 'total',
    isMainLift: d.isMainLift && canBeMainLift(d),
  };
}

export type SkillProblem = 'name' | 'increment';

const incrementOk = (value: number | null, max: number) =>
  value === null || (Number.isFinite(value) && value > 0 && value <= max);

/** What stops a tidied draft being saved: a missing or long name, or an increment out of range. */
export function skillProblems(d: SkillDraft): SkillProblem[] {
  const problems: SkillProblem[] = [];
  const name = tidyName(d.name);
  if (name.length === 0 || name.length > SKILL_NAME_MAX) problems.push('name');
  if (
    !incrementOk(d.loadIncrementKg, MAX_INCREMENT.kg) ||
    !incrementOk(d.loadIncrementLb, MAX_INCREMENT.lb)
  ) {
    problems.push('increment');
  }
  return problems;
}

/** What a skill is used by: logged sets (FR-1.10), and draft or running plans (D-49). */
export interface SkillUsage {
  logged: boolean;
  planNames: readonly string[];
}

export type LockReason = 'built_in' | 'logged' | 'in_plan';

/**
 * The fields that can't change, and why. A built-in skill keeps all but its increments (FR-1.6,
 * D-49). A custom skill's tracking type and load convention lock once it is logged (D-16), and
 * while a draft or running plan uses it, whose prescriptions depend on them (D-49).
 */
export function lockedFields(
  skill: Pick<Skill, 'isCustom'>,
  usage: SkillUsage,
): Partial<Record<SkillField, LockReason>> {
  const locked: Partial<Record<SkillField, LockReason>> = {};
  if (!skill.isCustom) {
    for (const f of FIELDS) if (!INCREMENTS.includes(f)) locked[f] = 'built_in';
    return locked;
  }
  const reason = usage.logged ? 'logged' : usage.planNames.length > 0 ? 'in_plan' : null;
  if (reason) for (const f of TRACKING) locked[f] = reason;
  return locked;
}

export type SkillChange =
  | { ok: true; patch: Partial<SkillDraft> }
  | { ok: false; reason: 'locked' | 'bad_name' | 'bad_increment' };

const same = (a: SkillDraft[SkillField], b: SkillDraft[SkillField]) =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * An edit to a skill: the fields that actually change once tidied, or why it can't be saved.
 * Tidying can change fields the user didn't touch, such as the convention of a skill that stops
 * logging a load; those count as changes too, and are checked against the locks.
 */
export function skillChange(
  before: SkillDraft & Pick<Skill, 'isCustom'>,
  changes: Partial<SkillDraft>,
  usage: SkillUsage,
): SkillChange {
  const was = tidySkill(before);
  const next = tidySkill({ ...was, ...changes });
  const problems = skillProblems(next);
  if (problems.includes('name')) return { ok: false, reason: 'bad_name' };
  if (problems.includes('increment')) return { ok: false, reason: 'bad_increment' };

  const locked = lockedFields(before, usage);
  const patch: Partial<SkillDraft> = {};
  for (const f of FIELDS) {
    if (same(was[f], next[f])) continue;
    if (locked[f]) return { ok: false, reason: 'locked' };
    Object.assign(patch, { [f]: next[f] });
  }
  return { ok: true, patch };
}
