// DESIGN §3.11: Cycle Reviews and the Final Review (FR-3.4, FR-3.5, FR-3.8, FR-3.9, FR-3.14).
// Which cycles are due a review, what each skill's suggested 1RM is, and the reference figures
// shown beside it. Pure: the services store the results and refresh them (D-21).
import { e1rm, isQualifyingSet } from './e1rm';
import { roundLoadKg } from './rounding';
import { rootOf } from './schedule/generate';
import { toKg } from './units';
import type {
  CycleReview,
  FallbackIncreaseType,
  IncreaseRule,
  IncreaseType,
  LocalDate,
  LoggedSet,
  Phase,
  PlannedWorkout,
  Session,
  SuggestionSource,
  Unit,
} from './types';

// ── Suggestions (FR-3.5) ────────────────────────────────────────────────────────────────────

/** A logged set from the reviewed cycle. */
export interface ReviewSet extends LoggedSet {
  id: string;
  skillId: string;
}

/** A skill's suggested-increase rule: its own override, else its phase's default (FR-3.5). */
export interface IncreaseRuleSpec {
  type: IncreaseType;
  /** A fraction for `percent` (0.025), kilograms for `fixed`. */
  value: number | null;
  /** Pounds, for `fixed` rules shown to a pound user (C-8). */
  valueLb: number | null;
  fallbackType: FallbackIncreaseType | null;
  fallbackValue: number | null;
  fallbackValueLb: number | null;
}

export function ruleFor(
  phase: Phase,
  overrides: readonly IncreaseRule[],
  skillId: string,
): IncreaseRuleSpec {
  const own = overrides.find((r) => r.phaseId === phase.id && r.skillId === skillId);
  if (own) {
    return {
      type: own.increaseType,
      value: own.increaseValue,
      valueLb: own.increaseValueLb,
      fallbackType: own.fallbackType,
      fallbackValue: own.fallbackValue,
      fallbackValueLb: own.fallbackValueLb,
    };
  }
  return {
    type: phase.defaultIncreaseType,
    value: phase.defaultIncreaseValue,
    valueLb: phase.defaultIncreaseValueLb,
    fallbackType: phase.fallbackIncreaseType,
    fallbackValue: phase.fallbackIncreaseValue,
    fallbackValueLb: phase.fallbackIncreaseValueLb,
  };
}

export interface Suggestion {
  /** Null means "no increase suggested". */
  suggestedKg: number | null;
  source: Exclude<SuggestionSource, 'test_day'>;
  /** The estimated rule found no qualifying set, so its fallback applied (AC-27, AC-61). */
  isFallback: boolean;
  sourceSetId: string | null;
}

const NO_SUGGESTION: Suggestion = {
  suggestedKg: null,
  source: 'none',
  isFallback: false,
  sourceSetId: null,
};

/** A percentage or fixed rule applied to the current 1RM, rounded in the display unit (C-8). */
function stepped(
  type: 'percent' | 'fixed' | 'none',
  value: number | null,
  valueLb: number | null,
  currentKg: number,
  unit: Unit,
  inc: number,
): Suggestion {
  if (type === 'none') return NO_SUGGESTION;
  let raw: number;
  if (type === 'percent') {
    if (value === null) return NO_SUGGESTION;
    raw = currentKg * (1 + value);
  } else {
    // C-8: the display unit's own value; a rule given in one unit only applies in both.
    const lbKg = valueLb === null ? null : toKg(valueLb, 'lb');
    const stepKg = unit === 'lb' ? (lbKg ?? value) : (value ?? lbKg);
    if (stepKg === null) return NO_SUGGESTION;
    raw = currentKg + stepKg;
  }
  // D-47, AC-72: a rule smaller than one increment would round back to the current 1RM and
  // never move the lift, so it suggests at least one increment more.
  const rounded = roundLoadKg(raw, unit, inc);
  const minimum = raw > currentKg && rounded <= currentKg;
  return {
    suggestedKg: minimum ? roundLoadKg(currentKg + toKg(inc, unit), unit, inc) : rounded,
    source: type,
    isFallback: false,
    sourceSetId: null,
  };
}

/** The suggested 1RM for one skill (§3.11 `suggest`). `sets` are that skill's sets this cycle. */
export function suggest(
  rule: IncreaseRuleSpec,
  sets: readonly ReviewSet[],
  currentKg: number,
  unit: Unit,
  inc: number,
): Suggestion {
  if (rule.type !== 'estimated') {
    return stepped(rule.type, rule.value, rule.valueLb, currentKg, unit, inc);
  }
  const best = bestQualifying(sets);
  if (!best) {
    // No top set or AMRAP this cycle: the fallback applies, labelled as such (AC-27, AC-61).
    const fallback = stepped(
      rule.fallbackType ?? 'none',
      rule.fallbackValue,
      rule.fallbackValueLb,
      currentKg,
      unit,
      inc,
    );
    return { ...fallback, isFallback: true };
  }
  const rounded = roundLoadKg(best.e1rmKg, unit, inc);
  // At or below the current 1RM is a genuine signal: no increase, and no fallback (D-19, AC-26).
  if (rounded <= currentKg) return { ...NO_SUGGESTION, source: 'estimated' };
  return { suggestedKg: rounded, source: 'estimated', isFallback: false, sourceSetId: best.id };
}

function bestQualifying(sets: readonly ReviewSet[]): { id: string; e1rmKg: number } | null {
  let best: { id: string; e1rmKg: number } | null = null;
  for (const s of sets) {
    // A qualifying set has reps; one without a load can't estimate anything.
    if (!isQualifyingSet(s) || s.loadKg === null) continue;
    const kg = e1rm(s.loadKg, s.reps!, s.rpe);
    if (!best || kg > best.e1rmKg) best = { id: s.id, e1rmKg: kg };
  }
  return best;
}

/** Reference figures, information only (D-26): the heaviest single and the best estimate. */
export function reviewReference(
  sets: readonly ReviewSet[],
  unit: Unit,
  inc: number,
): { heaviestSingleKg: number | null; referenceE1rmKg: number | null } {
  let heaviest: number | null = null;
  for (const s of sets) {
    if (s.status !== 'completed' || s.isWarmup || s.reps !== 1 || s.loadKg === null) continue;
    heaviest = heaviest === null ? s.loadKg : Math.max(heaviest, s.loadKg);
  }
  const best = bestQualifying(sets);
  return {
    heaviestSingleKg: heaviest,
    referenceE1rmKg: best ? roundLoadKg(best.e1rmKg, unit, inc) : null,
  };
}

// ── Cycles (FR-3.8, FR-3.14, D-5, D-14) ──────────────────────────────────────────────────────

export interface CycleId {
  cycleGroupId: string;
  phaseCycleIndex: number;
}

export interface PlanCycle extends CycleId {
  /** Plan weeks; a cycle split by a deload spans it (D-14). */
  firstWeek: number;
  lastWeek: number;
  workouts: PlannedWorkout[];
}

/** A cycle's key; a review's too (the Final Review, with no cycle, has its own). */
export const cycleKey = (c: {
  cycleGroupId: string | null;
  phaseCycleIndex: number | null;
}): string => (c.cycleGroupId === null ? 'final' : `${c.cycleGroupId}#${c.phaseCycleIndex}`);

/** Every cycle with planned workouts, in plan order. A shift never changes a workout's cycle. */
export function planCycles(workouts: readonly PlannedWorkout[]): PlanCycle[] {
  const byKey = new Map<string, PlanCycle>();
  for (const w of workouts) {
    const key = cycleKey(w);
    const cycle = byKey.get(key);
    if (cycle) {
      cycle.firstWeek = Math.min(cycle.firstWeek, w.weekIndex);
      cycle.lastWeek = Math.max(cycle.lastWeek, w.weekIndex);
      cycle.workouts.push(w);
    } else {
      byKey.set(key, {
        cycleGroupId: w.cycleGroupId,
        phaseCycleIndex: w.phaseCycleIndex,
        firstWeek: w.weekIndex,
        lastWeek: w.weekIndex,
        workouts: [w],
      });
    }
  }
  // Two cycles never start in the same week: a plan week belongs to one cycle group.
  return [...byKey.values()].sort((a, b) => a.firstWeek - b.firstWeek);
}

/** A workout is resolved once it is completed, skipped or missed (FR-3.8). */
function isResolved(w: PlannedWorkout, today: LocalDate, inProgressIds: ReadonlySet<string>) {
  return w.status !== 'upcoming' || (w.scheduledDate < today && !inProgressIds.has(w.id));
}

export function isCycleResolved(
  workouts: readonly PlannedWorkout[],
  today: LocalDate,
  inProgressIds: ReadonlySet<string>,
): boolean {
  return workouts.every((w) => isResolved(w, today, inProgressIds));
}

/** FR-4.14: the program has ended once every workout is resolved. */
export function programEnded(
  workouts: readonly PlannedWorkout[],
  today: LocalDate,
  inProgressIds: ReadonlySet<string>,
): boolean {
  return workouts.length > 0 && isCycleResolved(workouts, today, inProgressIds);
}

/** The cycle that ends the program: the one reaching its last week. */
export function finalCycleOf(cycles: readonly PlanCycle[]): PlanCycle | null {
  return [...cycles].sort((a, b) => a.lastWeek - b.lastWeek).at(-1) ?? null;
}

export interface ReviewsDueInput {
  phases: readonly Phase[];
  workouts: readonly PlannedWorkout[];
  today: LocalDate;
  inProgressIds: ReadonlySet<string>;
  /** `cycleKey`s that already have a review, pending or completed. */
  existing: ReadonlySet<string>;
}

/**
 * The cycles that need a new pending Cycle Review (§3.11 `reviewDue`). The review mode is the
 * cycle group's: a continuation reads it from its original phase. The cycle that ends the
 * program never gets one; the Final Review replaces it (D-5, AC-49).
 */
export function cycleReviewsDue(input: ReviewsDueInput): PlanCycle[] {
  const cycles = planCycles(input.workouts);
  const final = finalCycleOf(cycles);
  const lastIndex = new Map<string, number>();
  for (const c of cycles) {
    lastIndex.set(c.cycleGroupId, Math.max(lastIndex.get(c.cycleGroupId) ?? 0, c.phaseCycleIndex));
  }
  return cycles.filter((c) => {
    if (c === final || input.existing.has(cycleKey(c))) return false;
    const group = input.phases.find((p) => p.id === c.cycleGroupId);
    if (!group) return false;
    const due =
      group.reviewMode === 'every_cycle' ||
      (group.reviewMode === 'end_of_phase' && c.phaseCycleIndex === lastIndex.get(c.cycleGroupId));
    return due && isCycleResolved(c.workouts, input.today, input.inProgressIds);
  });
}

export interface FinalReviewBasis {
  finalCycle: PlanCycle | null;
  /** The phase whose rule suggests (its cycle group's), or null for no suggestion (D-22). */
  rulePhaseId: string | null;
  /** Where the reference figures come from: the final cycle, or the last training cycle. */
  referenceCycle: PlanCycle | null;
}

/**
 * The Final Review without a Test Day (§3.11 `finalSuggest`, D-22): a program that ends in a
 * training phase uses that phase's rule on its final cycle; one that ends in a deload or taper
 * suggests nothing, with reference figures from the last training cycle.
 */
export function finalReviewBasis(
  phases: readonly Phase[],
  workouts: readonly PlannedWorkout[],
): FinalReviewBasis {
  const cycles = planCycles(workouts);
  const finalCycle = finalCycleOf(cycles);
  const last = [...phases].sort((a, b) => a.sortOrder - b.sortOrder).at(-1);
  if (!finalCycle || !last) return { finalCycle, rulePhaseId: null, referenceCycle: null };
  if (last.type === 'training') {
    return { finalCycle, rulePhaseId: rootOf(last), referenceCycle: finalCycle };
  }
  const training = new Set(phases.filter((p) => p.type === 'training').map((p) => p.id));
  const referenceCycle = cycles.filter((c) => training.has(c.cycleGroupId)).at(-1) ?? null;
  return { finalCycle, rulePhaseId: null, referenceCycle };
}

/**
 * Pending reviews in the order they must be completed (D-6): oldest cycle first, the Final
 * Review last. A review whose cycle has no workouts left sorts after the known ones.
 */
export function reviewOrder(
  reviews: readonly CycleReview[],
  workouts: readonly PlannedWorkout[],
): CycleReview[] {
  const firstWeek = new Map(planCycles(workouts).map((c) => [cycleKey(c), c.firstWeek]));
  const rank = (r: CycleReview): number => {
    if (r.kind === 'final') return Number.MAX_SAFE_INTEGER;
    return firstWeek.get(cycleKey(r)) ?? Number.MAX_SAFE_INTEGER - 1;
  };
  return reviews.filter((r) => r.status === 'pending').sort((a, b) => rank(a) - rank(b));
}

// ── Cycle lock (FR-3.3b, FR-3.4, AC-17) ──────────────────────────────────────────────────────

/**
 * `this_cycle`: the current cycle has a logged session, or one is in progress, so the 1RMs are
 * locked until its review. `reviews_only`: a session has been logged, so they change only through
 * reviews. `open`: no session yet, so they can still be edited (FR-3.3b).
 */
export type OneRmLock = 'open' | 'this_cycle' | 'reviews_only';

export function oneRmLock(
  sessions: readonly (Pick<Session, 'status'> & {
    cycleGroupId: string | null;
    phaseCycleIndex: number | null;
  })[],
  current: CycleId | null,
): OneRmLock {
  if (sessions.some((s) => s.status === 'in_progress')) return 'this_cycle';
  const logged = sessions.filter((s) => s.status === 'completed');
  if (
    current &&
    logged.some(
      (s) =>
        s.cycleGroupId === current.cycleGroupId && s.phaseCycleIndex === current.phaseCycleIndex,
    )
  ) {
    return 'this_cycle';
  }
  return logged.length > 0 ? 'reviews_only' : 'open';
}
