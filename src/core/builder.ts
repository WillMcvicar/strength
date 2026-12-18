// DESIGN §7.10 — the plan builder's rules (FR-1.9, FR-2.4–2.7, FR-2.11, FR-2.12, FR-2.15, D-19,
// D-20, D-30, D-48). Services apply these to stored rows; the builder screens show their results.
import { MAX_PLAN_WEEKS, rootOf } from './schedule/generate';
import type {
  CycleExercise,
  CycleSet,
  CycleSlot,
  CycleWorkout,
  FallbackIncreaseType,
  IncreaseRule,
  IncreaseType,
  LoadType,
  Phase,
  Skill,
} from './types';

export type SkillShape = Pick<Skill, 'trackingType' | 'loadConvention' | 'isMainLift'>;

/** A set prescription before it is stored: the editor's unit of work. */
export type SetInput = Omit<CycleSet, 'id' | 'cycleExerciseId' | 'setIndex'>;

const WEEK_LETTERS = 'ABCDEFGH';
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const bySortOrder = <T extends { sortOrder: number }>(a: T, b: T) => a.sortOrder - b.sortOrder;

/**
 * FR-2.4: a new plan is one 12-week training phase with 2-week cycles. Its lifts' increases are
 * estimated from top sets, with a +2.5% fallback when a cycle has none (FR-3.5, AC-61, D-48).
 */
export function newTrainingPhase(id: string, planId: string): Phase {
  return {
    id,
    templateId: null,
    planId,
    sortOrder: 1,
    name: 'Training',
    type: 'training',
    reviewMode: 'every_cycle',
    lengthWeeks: 12,
    cycleLengthWeeks: 2,
    volumeFactor: null,
    loadFactor: null,
    rpeCap: null,
    restDaysAtEnd: null,
    hasTestDay: false,
    generatedFromPhaseId: null,
    continuesPhaseId: null,
    continuesOffsetWeeks: null,
    defaultIncreaseType: 'estimated',
    defaultIncreaseValue: null,
    defaultIncreaseValueLb: null,
    fallbackIncreaseType: 'percent',
    fallbackIncreaseValue: 0.025,
    fallbackIncreaseValueLb: null,
  };
}

// ───────────── Load types and default sets (FR-1.9, FR-2.4) ─────────────

/** FR-1.9: only `weight_reps` skills loaded in total can be %-based or have top sets. */
export function canBePercentBased(skill: Pick<SkillShape, 'trackingType' | 'loadConvention'>) {
  return skill.trackingType === 'weight_reps' && skill.loadConvention === 'total';
}

/** The load types the set editor offers for a skill, in the order §7.10 shows them. */
export function loadTypesFor(skill: SkillShape): LoadType[] {
  switch (skill.trackingType) {
    case 'weight_reps':
      return canBePercentBased(skill)
        ? ['percent_tm', 'top_set', 'double_progression', 'fixed']
        : ['double_progression', 'fixed'];
    case 'bodyweight_plus_load':
      return ['bodyweight', 'double_progression', 'fixed'];
    default:
      return ['bodyweight'];
  }
}

const BLANK: SetInput = {
  isWarmup: false,
  repsMin: null,
  repsMax: null,
  isAmrap: false,
  targetRpeMin: null,
  targetRpeMax: null,
  loadType: 'bodyweight',
  loadPercent: null,
  fixedLoadKg: null,
  targetTimeSec: null,
};

const times = (n: number, set: SetInput): SetInput[] => Array.from({ length: n }, () => set);

/** The sets an exercise starts with when it is added from the library (FR-1.7). */
export function defaultSets(skill: SkillShape): SetInput[] {
  if (canBePercentBased(skill) && skill.isMainLift) {
    return times(3, {
      ...BLANK,
      loadType: 'percent_tm',
      loadPercent: 0.75,
      repsMin: 5,
      repsMax: 5,
      targetRpeMin: 7,
      targetRpeMax: 8,
    });
  }
  switch (skill.trackingType) {
    case 'weight_reps':
      return times(3, {
        ...BLANK,
        loadType: 'double_progression',
        repsMin: 8,
        repsMax: 12,
        targetRpeMin: 7,
        targetRpeMax: 9,
      });
    case 'bodyweight_plus_load':
    case 'reps_only':
      return times(3, { ...BLANK, repsMin: 8, repsMax: 12 });
    case 'time':
      return times(3, { ...BLANK, targetTimeSec: 30 });
    case 'completion_only':
      return [BLANK];
  }
}

/** FR-3.3: a skill needs a 1RM when any of its sets, warm-ups included, is %-based. */
export function needsOneRm(sets: readonly Pick<SetInput, 'loadType'>[]): boolean {
  return sets.some((s) => s.loadType === 'percent_tm' || s.loadType === 'top_set');
}

// ───────────── Increase rules (FR-3.5, C-8) ─────────────

/** A suggested-increase rule as the builder edits it, for a phase or one lift. */
export interface RuleInput {
  type: IncreaseType;
  value: number | null;
  valueLb: number | null;
  fallbackType: FallbackIncreaseType | null;
  fallbackValue: number | null;
  fallbackValueLb: number | null;
}

/** A percentage rule adds more than 0% and at most 20% a cycle. */
const MAX_RULE_PERCENT = 0.2;

const okPercent = (value: number | null, valueLb: number | null) =>
  value !== null && value > 0 && value <= MAX_RULE_PERCENT && valueLb === null;
// C-8: a fixed step may be given in one unit only; it then applies in both.
const okFixed = (kg: number | null, lb: number | null) =>
  (kg !== null || lb !== null) && (kg === null || kg > 0) && (lb === null || lb > 0);

/** Whether a rule's values fit its type. Only the estimated rule has a fallback (FR-3.5). */
export function checkRule(rule: RuleInput): boolean {
  const noFallback =
    rule.fallbackType === null && rule.fallbackValue === null && rule.fallbackValueLb === null;
  switch (rule.type) {
    case 'percent':
      return okPercent(rule.value, rule.valueLb) && noFallback;
    case 'fixed':
      return okFixed(rule.value, rule.valueLb) && noFallback;
    case 'none':
      return rule.value === null && rule.valueLb === null && noFallback;
    case 'estimated': {
      if (rule.value !== null || rule.valueLb !== null) return false;
      switch (rule.fallbackType) {
        case 'percent':
          return okPercent(rule.fallbackValue, rule.fallbackValueLb);
        case 'fixed':
          return okFixed(rule.fallbackValue, rule.fallbackValueLb);
        default:
          return rule.fallbackValue === null && rule.fallbackValueLb === null;
      }
    }
  }
}

// ───────────── Set checks (FR-2.4, D-19) ─────────────

export type SetRejection =
  'no_working_sets' | 'load_type' | 'top_set' | 'reps' | 'time' | 'rpe' | 'percent' | 'fixed_load';

export type SetCheck = { ok: true } | { ok: false; reason: SetRejection; index: number };

const REP_TRACKED = new Set(['weight_reps', 'reps_only', 'bodyweight_plus_load']);
const MAX_REPS = 100;
/** %-based loads run up to 120% of TM, e.g. heavy singles above the training max. */
const MAX_PERCENT = 1.2;

const isReps = (n: number | null): n is number =>
  n !== null && Number.isInteger(n) && n >= 1 && n <= MAX_REPS;
const isRpe = (n: number) => n >= 6 && n <= 10 && Number.isInteger(n * 2);

function setRejection(s: SetInput, skill: SkillShape): SetRejection | null {
  if (!loadTypesFor(skill).includes(s.loadType)) return 'load_type';
  if (
    s.loadType === 'top_set' &&
    (s.isWarmup || s.isAmrap || s.repsMax === null || s.repsMax > 5 || s.targetRpeMax === null)
  ) {
    return 'top_set';
  }

  if (REP_TRACKED.has(skill.trackingType)) {
    if (!isReps(s.repsMin) || !isReps(s.repsMax) || s.repsMin > s.repsMax) return 'reps';
    if (s.isAmrap && s.isWarmup) return 'reps';
  } else if (s.repsMin !== null || s.repsMax !== null || s.isAmrap) {
    return 'reps';
  }

  const timed = skill.trackingType === 'time';
  if (timed !== (s.targetTimeSec !== null)) return 'time';
  if (timed && !(Number.isInteger(s.targetTimeSec) && s.targetTimeSec! > 0)) return 'time';

  if (s.targetRpeMax !== null && !isRpe(s.targetRpeMax)) return 'rpe';
  if (s.targetRpeMin !== null) {
    if (s.targetRpeMax === null || !isRpe(s.targetRpeMin) || s.targetRpeMin > s.targetRpeMax) {
      return 'rpe';
    }
  }

  const percentBased = s.loadType === 'percent_tm' || s.loadType === 'top_set';
  if (percentBased !== (s.loadPercent !== null)) return 'percent';
  if (percentBased && !(s.loadPercent! > 0 && s.loadPercent! <= MAX_PERCENT)) return 'percent';

  if ((s.loadType === 'fixed') !== (s.fixedLoadKg !== null)) return 'fixed_load';
  // FR-1.2: a negative added load means assisted, which only weighted bodyweight skills log.
  if (
    s.fixedLoadKg !== null &&
    s.fixedLoadKg < 0 &&
    skill.trackingType !== 'bodyweight_plus_load'
  ) {
    return 'fixed_load';
  }
  return null;
}

/** Checks an exercise's sets against its skill. The editor offers only valid values; this guards. */
export function checkSets(sets: readonly SetInput[], skill: SkillShape): SetCheck {
  for (const [index, s] of sets.entries()) {
    const reason = setRejection(s, skill);
    if (reason) return { ok: false, reason, index };
  }
  if (!sets.some((s) => !s.isWarmup)) return { ok: false, reason: 'no_working_sets', index: -1 };
  return { ok: true };
}

// ───────────── The set editor (§7.10) ─────────────

/** "Same for all sets" edits the straight sets: the working sets that aren't top sets. */
const isStraight = (s: SetInput) => !s.isWarmup && s.loadType !== 'top_set';

const sameSet = (a: SetInput, b: SetInput) =>
  (Object.keys(BLANK) as (keyof SetInput)[]).every((k) => a[k] === b[k]);

/** Whether the straight sets are identical, so "Same for all sets" can start ticked. */
export function allSame(sets: readonly SetInput[]): boolean {
  const straight = sets.filter(isStraight);
  return straight.every((s) => sameSet(s, straight[0]!));
}

/** "Same for all sets": the warm-ups and top sets as they are, then `count` copies of `spec`. */
export function withStraightSets(
  sets: readonly SetInput[],
  spec: SetInput,
  count: number,
): SetInput[] {
  return [...sets.filter((s) => !isStraight(s)), ...times(count, spec)];
}

/** "Add top set" (§7.10): 1–3 reps @ RPE 8, pre-filled at 97.5% TM, all editable. */
export const TOP_SET_DEFAULT: SetInput = {
  ...BLANK,
  loadType: 'top_set',
  loadPercent: 0.975,
  repsMin: 1,
  repsMax: 3,
  targetRpeMin: 8,
  targetRpeMax: 8,
};

const firstWorking = (sets: readonly SetInput[]) => {
  const i = sets.findIndex((s) => !s.isWarmup);
  return i === -1 ? sets.length : i;
};

const insertAt = (sets: readonly SetInput[], index: number, set: SetInput) => [
  ...sets.slice(0, index),
  set,
  ...sets.slice(index),
];

/** Inserts a top set before the working sets, which become its back-off sets. */
export function withTopSet(sets: readonly SetInput[]): SetInput[] {
  return insertAt(sets, firstWorking(sets), TOP_SET_DEFAULT);
}

/**
 * Adds a warm-up after the existing ones, from the first working set: 5 reps at 50% TM for a
 * %-based exercise, half a fixed load, or the same load at the bottom of the rep range.
 */
export function withWarmup(sets: readonly SetInput[]): SetInput[] {
  const at = firstWorking(sets);
  const first = sets[at];
  if (!first) return [...sets];
  const base: SetInput = {
    ...first,
    isWarmup: true,
    isAmrap: false,
    targetRpeMin: null,
    targetRpeMax: null,
    repsMax: first.repsMin,
  };
  const warmup: SetInput =
    first.loadType === 'percent_tm' || first.loadType === 'top_set'
      ? { ...base, loadType: 'percent_tm', loadPercent: 0.5, repsMin: 5, repsMax: 5 }
      : first.loadType === 'fixed'
        ? { ...base, fixedLoadKg: first.fixedLoadKg! * 0.5 }
        : base;
  return insertAt(sets, at, warmup);
}

export function withoutSet(sets: readonly SetInput[], index: number): SetInput[] {
  return sets.filter((_, i) => i !== index);
}

/** "Add set": a copy of the last working set, or of the last set when all are warm-ups. */
export function withSetAdded(sets: readonly SetInput[]): SetInput[] {
  const last = sets.findLast((s) => !s.isWarmup) ?? sets.at(-1);
  return last ? [...sets, { ...last, isWarmup: false }] : [...sets];
}

/**
 * The load type picker: a set keeps what still applies. A %-based set keeps its percentage (75%
 * TM if it had none), a fixed one its load (0 until one is entered), and a top set starts from
 * the §7.10 defaults, since its reps and RPE have their own limits (D-19).
 */
export function withLoadType(set: SetInput, loadType: LoadType): SetInput {
  if (loadType === 'top_set') return { ...TOP_SET_DEFAULT, loadPercent: set.loadPercent ?? 0.975 };
  const base: SetInput = { ...set, loadType, loadPercent: null, fixedLoadKg: null };
  switch (loadType) {
    case 'percent_tm':
      return { ...base, loadPercent: set.loadPercent ?? 0.75 };
    case 'fixed':
      return { ...base, fixedLoadKg: set.fixedLoadKg ?? 0 };
    default:
      return base;
  }
}

// ───────────── Exercise order and supersets (FR-2.7) ─────────────

export interface OrderedExercise {
  id: string;
  sortOrder: number;
  supersetGroup: string | null;
}

/**
 * Renumbers the list and keeps supersets whole: an exercise not next to another of its group
 * leaves it, because a session runs a superset's exercises as one round (§7.6).
 */
function tidy<T extends OrderedExercise>(list: readonly T[]): T[] {
  return list.map((e, i) => {
    const linked =
      e.supersetGroup !== null &&
      (list[i - 1]?.supersetGroup === e.supersetGroup ||
        list[i + 1]?.supersetGroup === e.supersetGroup);
    return { ...e, sortOrder: i + 1, supersetGroup: linked ? e.supersetGroup : null };
  });
}

/** Moves an exercise one place up (−1) or down (+1). */
export function moveExercise<T extends OrderedExercise>(
  list: readonly T[],
  id: string,
  direction: -1 | 1,
): T[] {
  const ordered = [...list].sort(bySortOrder);
  const from = ordered.findIndex((e) => e.id === id);
  const to = from + direction;
  if (from !== -1 && to >= 0 && to < ordered.length) {
    [ordered[from], ordered[to]] = [ordered[to]!, ordered[from]!];
  }
  return tidy(ordered);
}

/** "Link as superset" (§7.10): two or more exercises, gathered at the first one's place. */
export function linkSuperset<T extends OrderedExercise>(
  list: readonly T[],
  ids: readonly string[],
  groupId: string,
): T[] {
  const ordered = [...list].sort(bySortOrder);
  const chosen = ordered.filter((e) => ids.includes(e.id));
  if (chosen.length < 2) return tidy(ordered);
  const at = ordered.indexOf(chosen[0]!);
  const rest = ordered.filter((e) => !ids.includes(e.id));
  return tidy([
    ...rest.slice(0, at),
    ...chosen.map((e) => ({ ...e, supersetGroup: groupId })),
    ...rest.slice(at),
  ]);
}

/** Unlinks the whole superset an exercise belongs to. */
export function unlinkSuperset<T extends OrderedExercise>(list: readonly T[], id: string): T[] {
  const group = list.find((e) => e.id === id)?.supersetGroup ?? null;
  return tidy(
    [...list]
      .sort(bySortOrder)
      .map((e) =>
        group !== null && e.supersetGroup === group ? { ...e, supersetGroup: null } : e,
      ),
  );
}

// ───────────── Schedule text (§7.10, FR-2.5, FR-2.15) ─────────────

const listed = (items: readonly string[]) =>
  items.length === 1 ? items[0]! : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

/**
 * Where a workout appears, for its editor: "Mon and Fri in week A, Wed in week B". Days run from
 * the week-start day. A one-week cycle needs no week letter. Null when it is on no day.
 */
export function whereUsed(
  workoutId: string,
  slots: readonly CycleSlot[],
  cycleLengthWeeks: number,
  weekStart: number,
): string | null {
  const own = slots.filter(
    (s) => s.cycleWorkoutId === workoutId && s.retiredFromGroupWeek === null,
  );
  if (own.length === 0) return null;
  const weeks = [...new Set(own.map((s) => s.cycleWeekIndex))].sort((a, b) => a - b);
  return weeks
    .map((week) => {
      const days = own
        .filter((s) => s.cycleWeekIndex === week)
        .map((s) => s.weekday)
        .sort((a, b) => ((a - weekStart + 7) % 7) - ((b - weekStart + 7) % 7))
        .map((d) => DAY_NAMES[d]!);
      const when = listed(days);
      return cycleLengthWeeks === 1 ? when : `${when} in week ${WEEK_LETTERS[week - 1]}`;
    })
    .join(', ');
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * FR-2.5: how a phase's training weeks divide into cycles, with the partial-cycle notice when
 * they don't divide evenly: "13 training weeks = 6 cycles plus week A of cycle 7".
 */
export function cycleNote(
  trainingWeeks: number,
  cycleLengthWeeks: number,
): { text: string; partial: boolean } {
  const full = Math.floor(trainingWeeks / cycleLengthWeeks);
  const rest = trainingWeeks % cycleLengthWeeks;
  const parts: string[] = [];
  if (full > 0) parts.push(plural(full, 'cycle'));
  if (rest > 0) {
    const weeks = rest === 1 ? 'week A' : `weeks A–${WEEK_LETTERS[rest - 1]}`;
    parts.push(`${weeks} of cycle ${full + 1}`);
  }
  return {
    text: `${plural(trainingWeeks, 'training week')} = ${parts.join(' plus ')}`,
    partial: rest > 0,
  };
}

// ───────────── The rule check (§7.10) ─────────────

const isPercentSet = (s: SetInput) => s.loadType === 'percent_tm' || s.loadType === 'top_set';

/**
 * The %-based lifts whose rule is "estimated" but that have no top set or AMRAP set in the
 * phase, so every review falls back (§7.10): "Squat has no top set, so its increases will always
 * use the fallback rule." Sorted by skill id.
 */
export function fallbackOnlyLifts(
  phase: Pick<Phase, 'defaultIncreaseType'>,
  rules: readonly Pick<IncreaseRule, 'skillId' | 'increaseType'>[],
  exercises: readonly { skillId: string; sets: readonly SetInput[] }[],
): string[] {
  const percent = new Set<string>();
  const qualifying = new Set<string>();
  for (const { skillId, sets } of exercises) {
    const working = sets.filter((s) => !s.isWarmup);
    if (working.some(isPercentSet)) percent.add(skillId);
    if (working.some((s) => s.loadType === 'top_set' || s.isAmrap)) qualifying.add(skillId);
  }
  const ruleOf = (skillId: string) =>
    rules.find((r) => r.skillId === skillId)?.increaseType ?? phase.defaultIncreaseType;
  return [...percent].filter((id) => ruleOf(id) === 'estimated' && !qualifying.has(id)).sort();
}

// ───────────── Save (§7.10) ─────────────

export type SaveIssue =
  | { kind: 'no_days' }
  | { kind: 'empty_week'; phaseId: string; cycleWeekIndex: number }
  | { kind: 'empty_workout'; workoutId: string }
  | { kind: 'unused_workout'; workoutId: string }
  | { kind: 'ineligible_set'; exerciseId: string };

export interface SaveInput {
  phases: readonly Phase[];
  workouts: readonly CycleWorkout[];
  exercises: readonly CycleExercise[];
  sets: readonly CycleSet[];
  slots: readonly CycleSlot[];
  skills: ReadonlyMap<string, SkillShape>;
}

/**
 * What Save checks before a draft goes to Plan setup (§7.10): a day to train on, every cycle week
 * with a day (or a planned rest week the user confirms), no empty or unused workout, and
 * %-based sets only on skills that allow them (FR-1.9). Continuations have no blueprint of their
 * own, so only original phases and deloads are checked.
 */
export function saveIssues(input: SaveInput): SaveIssue[] {
  const issues: SaveIssue[] = [];
  const live = input.slots.filter((s) => s.retiredFromGroupWeek === null);
  const owners = [...input.phases].sort(bySortOrder).filter((p) => p.continuesPhaseId === null);
  if (!owners.some((p) => live.some((s) => s.phaseId === p.id))) issues.push({ kind: 'no_days' });

  for (const p of owners) {
    for (let week = 1; week <= p.cycleLengthWeeks; week++) {
      if (!live.some((s) => s.phaseId === p.id && s.cycleWeekIndex === week)) {
        issues.push({ kind: 'empty_week', phaseId: p.id, cycleWeekIndex: week });
      }
    }
    const workouts = input.workouts
      .filter((w) => w.phaseId === p.id && w.kind === 'normal')
      .sort(bySortOrder);
    for (const w of workouts) {
      if (!input.exercises.some((e) => e.cycleWorkoutId === w.id)) {
        issues.push({ kind: 'empty_workout', workoutId: w.id });
      }
      if (!live.some((s) => s.cycleWorkoutId === w.id)) {
        issues.push({ kind: 'unused_workout', workoutId: w.id });
      }
    }
  }

  for (const e of input.exercises) {
    const skill = input.skills.get(e.skillId);
    const sets = input.sets.filter((s) => s.cycleExerciseId === e.id);
    if (skill && !canBePercentBased(skill) && sets.some(isPercentSet)) {
      issues.push({ kind: 'ineligible_set', exerciseId: e.id });
    }
  }
  return issues;
}

// ───────────── Phase changes in a draft (FR-2.4, FR-2.11, FR-2.12, D-48) ─────────────

type PhaseUpdate = { id: string; patch: Partial<Pick<Phase, 'lengthWeeks' | 'sortOrder'>> };

export type LengthChange =
  | { ok: true; updates: PhaseUpdate[] }
  | { ok: false; reason: 'not_found' | 'too_short' | 'too_long' };

const planWeeks = (phases: readonly Phase[]) => phases.reduce((n, p) => n + p.lengthWeeks, 0);

/**
 * Sets a phase's training weeks. A phase with a deload inside it is one phase in the builder
 * (FR-2.11), so the change falls on its last part; every part stays at least a week long.
 */
export function planGroupLength(
  phases: readonly Phase[],
  rootId: string,
  trainingWeeks: number,
): LengthChange {
  const parts = [...phases]
    .sort(bySortOrder)
    .filter((p) => p.type === 'training' && rootOf(p) === rootId);
  const last = parts.at(-1);
  if (!last || !Number.isInteger(trainingWeeks)) return { ok: false, reason: 'not_found' };
  const lastWeeks = trainingWeeks - planWeeks(parts) + last.lengthWeeks;
  if (lastWeeks < 1) return { ok: false, reason: 'too_short' };
  if (planWeeks(phases) - last.lengthWeeks + lastWeeks > MAX_PLAN_WEEKS) {
    return { ok: false, reason: 'too_long' };
  }
  return {
    ok: true,
    updates:
      lastWeeks === last.lengthWeeks ? [] : [{ id: last.id, patch: { lengthWeeks: lastWeeks } }],
  };
}

/** A deload lasts 1 or 2 weeks (FR-2.12), within the 52-week limit. */
export function planDeloadLength(
  phases: readonly Phase[],
  deloadId: string,
  weeks: number,
): LengthChange {
  const deload = phases.find((p) => p.id === deloadId && p.type === 'deload');
  if (!deload || !Number.isInteger(weeks)) return { ok: false, reason: 'not_found' };
  if (weeks < 1) return { ok: false, reason: 'too_short' };
  if (weeks > 2 || planWeeks(phases) - deload.lengthWeeks + weeks > MAX_PLAN_WEEKS) {
    return { ok: false, reason: 'too_long' };
  }
  return {
    ok: true,
    updates: weeks === deload.lengthWeeks ? [] : [{ id: deloadId, patch: { lengthWeeks: weeks } }],
  };
}

/** The slots a shorter cycle no longer reaches. */
export function slotsBeyondCycle(
  slots: readonly CycleSlot[],
  phaseId: string,
  cycleLengthWeeks: number,
): string[] {
  return slots
    .filter((s) => s.phaseId === phaseId && s.cycleWeekIndex > cycleLengthWeeks)
    .map((s) => s.id);
}

export type DeloadRemoval =
  | { ok: true; deleteIds: string[]; updates: PhaseUpdate[] }
  | { ok: false; reason: 'not_found' | 'not_deload' };

/**
 * "Remove deload" in a draft (D-48): the deload goes, and a continuation right after it joins
 * the part before it again, so Block 1 (6) · Deload · continuation (6) becomes 12 weeks.
 * Later continuations keep their offsets: the weeks of their group before them don't change.
 */
export function planDeloadRemoval(phases: readonly Phase[], deloadId: string): DeloadRemoval {
  const ordered = [...phases].sort(bySortOrder);
  const i = ordered.findIndex((p) => p.id === deloadId);
  if (i === -1) return { ok: false, reason: 'not_found' };
  if (ordered[i]!.type !== 'deload') return { ok: false, reason: 'not_deload' };

  const before = ordered[i - 1];
  const after = ordered[i + 1];
  const merge =
    before !== undefined &&
    after !== undefined &&
    after.continuesPhaseId !== null &&
    rootOf(after) === rootOf(before);
  const deleteIds = merge ? [deloadId, after.id] : [deloadId];

  const updates: PhaseUpdate[] = [];
  ordered
    .filter((p) => !deleteIds.includes(p.id))
    .forEach((p, index) => {
      const patch: PhaseUpdate['patch'] = {};
      if (merge && p.id === before.id) patch.lengthWeeks = p.lengthWeeks + after.lengthWeeks;
      if (p.sortOrder !== index + 1) patch.sortOrder = index + 1;
      if (Object.keys(patch).length > 0) updates.push({ id: p.id, patch });
    });
  return { ok: true, deleteIds, updates };
}

/**
 * The phase whose blueprint a deload is rebuilt from (FR-2.12, D-48): the original of the part
 * it was generated from, or, if that link is gone, of the training phase just before it.
 */
export function deloadSourcePhaseId(phases: readonly Phase[], deloadId: string): string | null {
  const ordered = [...phases].sort(bySortOrder);
  const i = ordered.findIndex((p) => p.id === deloadId && p.type === 'deload');
  if (i === -1) return null;
  const from = ordered.find((p) => p.id === ordered[i]!.generatedFromPhaseId);
  const source = from ?? ordered.slice(0, i).findLast((p) => p.type === 'training');
  return source ? rootOf(source) : null;
}

/**
 * C-5, D-48: workouts with no days left that past planned workouts refer to. Deleting one keeps
 * its row, so History and Workout detail can still show it; the builder lists it as "Not on any
 * day" without Delete, and it can be put on a day again.
 */
export function keptForHistory(
  workouts: readonly CycleWorkout[],
  slots: readonly CycleSlot[],
  referenced: ReadonlySet<string>,
): string[] {
  return workouts
    .filter(
      (w) =>
        referenced.has(w.id) &&
        !slots.some((s) => s.cycleWorkoutId === w.id && s.retiredFromGroupWeek === null),
    )
    .map((w) => w.id);
}
