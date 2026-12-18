// DESIGN §3.11: Cycle Reviews and the Final Review (FR-3.4, FR-3.5, FR-3.8, FR-3.9, FR-3.14; D-5,
// D-6, D-19, D-22, D-26, C-8). Worked numbers are the SRS's and §3.11's.
import { addDays } from './dates';
import {
  cycleKey,
  cycleReviewsDue,
  finalReviewBasis,
  isCycleResolved,
  oneRmLock,
  planCycles,
  programEnded,
  reviewOrder,
  reviewReference,
  ruleFor,
  suggest,
  type IncreaseRuleSpec,
  type ReviewSet,
} from './reviews';
import type { CycleReview, IncreaseRule, Phase, PlannedWorkout } from './types';

// ── Suggestions (FR-3.5) ────────────────────────────────────────────────────────────────────

const set = (over: Partial<ReviewSet> = {}): ReviewSet => ({
  id: 's1',
  skillId: 'skill_bench_press',
  status: 'completed',
  isWarmup: false,
  isTopSet: false,
  isAmrap: false,
  reps: 5,
  rpe: 8,
  loadKg: 100,
  ...over,
});

const rule = (over: Partial<IncreaseRuleSpec> = {}): IncreaseRuleSpec => ({
  type: 'estimated',
  value: null,
  valueLb: null,
  fallbackType: 'percent',
  fallbackValue: 0.025,
  fallbackValueLb: null,
  ...over,
});

describe('AC-25 Estimated suggestion', () => {
  it('suggests 117.5 kg from a bench top set of 100 kg × 3 @ RPE 8 (100 × (1 + 5/30) = 116.7)', () => {
    const top = set({ id: 'top', isTopSet: true, reps: 3, rpe: 8 });
    expect(suggest(rule(), [top], 110, 'kg', 2.5)).toEqual({
      suggestedKg: 117.5,
      source: 'estimated',
      isFallback: false,
      sourceSetId: 'top',
    });
  });

  it('uses the best qualifying set, AMRAPs included (no RPE means RIR 0)', () => {
    const sets = [
      set({ id: 'top', isTopSet: true, reps: 3, rpe: 8 }), // 116.7
      set({ id: 'amrap', isAmrap: true, reps: 5, rpe: null, loadKg: 102.5 }), // 119.6
      set({ id: 'warm', isTopSet: true, isWarmup: true, reps: 1, rpe: 10, loadKg: 200 }),
      set({ id: 'light', isTopSet: true, reps: 3, rpe: 7, loadKg: 90 }), // 108
      set({ id: 'unloaded', isAmrap: true, reps: 5, rpe: null, loadKg: null }),
    ];
    expect(suggest(rule(), sets, 110, 'kg', 2.5)).toMatchObject({
      suggestedKg: 120,
      sourceSetId: 'amrap',
    });
  });
});

describe('AC-26 Estimate below current', () => {
  it('shows no increase, with 105 kg as reference, and doesn’t use the fallback', () => {
    // 90 kg × 5 @ RPE 10: 90 × (1 + 5/30) = 105.
    const top = set({ isTopSet: true, reps: 5, rpe: 10, loadKg: 90 });
    expect(suggest(rule(), [top], 110, 'kg', 2.5)).toEqual({
      suggestedKg: null,
      source: 'estimated',
      isFallback: false,
      sourceSetId: null,
    });
    expect(reviewReference([top], 'kg', 2.5)).toEqual({
      heaviestSingleKg: null,
      referenceE1rmKg: 105,
    });
  });

  it('counts an estimate equal to the current 1RM as no increase too', () => {
    const top = set({ isTopSet: true, reps: 1, rpe: 10, loadKg: 110 });
    expect(suggest(rule(), [top], 110, 'kg', 2.5).suggestedKg).toBeNull();
  });
});

describe('AC-27 No qualifying sets', () => {
  it('uses the +2.5% fallback for a Hypertrophy cycle of 8–12 rep sets, labelled as a fallback', () => {
    const sets = [set({ reps: 10, rpe: 8 }), set({ reps: 12, rpe: 9, isAmrap: true })];
    // 100 × 1.025 = 102.5.
    expect(suggest(rule(), sets, 100, 'kg', 2.5)).toEqual({
      suggestedKg: 102.5,
      source: 'percent',
      isFallback: true,
      sourceSetId: null,
    });
  });
});

describe('AC-61 Back-off sets don’t qualify', () => {
  it('suggests 142.5 kg from the +2.5% fallback when only back-off sets were logged', () => {
    // 100 × 5 @ RPE 8 = 123.3 kg doesn't qualify; 140 × 1.025 = 143.5 → 142.5.
    const backOff = [set({ reps: 5, rpe: 8 }), set({ id: 's2', reps: 5, rpe: 8 })];
    expect(suggest(rule(), backOff, 140, 'kg', 2.5)).toEqual({
      suggestedKg: 142.5,
      source: 'percent',
      isFallback: true,
      sourceSetId: null,
    });
    expect(reviewReference(backOff, 'kg', 2.5).referenceE1rmKg).toBeNull();
  });
});

describe('AC-72 A rule smaller than one increment', () => {
  it('suggests one increment more when a percentage rounds back to the current 1RM', () => {
    // 40 × 1.025 = 41 → 40, no increase; at least one increment: 42.5.
    const pct = rule({ type: 'percent', value: 0.025, fallbackType: null });
    expect(suggest(pct, [], 40, 'kg', 2.5)).toEqual({
      suggestedKg: 42.5,
      source: 'percent',
      isFallback: false,
      sourceSetId: null,
    });
  });

  it('does the same for a fallback, and steps in the display unit', () => {
    // No qualifying set: the +2.5% fallback on 40 kg → 42.5.
    expect(suggest(rule(), [], 40, 'kg', 2.5)).toMatchObject({
      suggestedKg: 42.5,
      isFallback: true,
    });
    // 100 kg = 220.46 lb; +1 lb = 221.46 → 220 lb, no increase; one 5 lb step: 225.46 → 225 lb.
    const fixed = rule({ type: 'fixed', value: 0.5, valueLb: 1, fallbackType: null });
    expect(suggest(fixed, [], 100, 'lb', 5).suggestedKg).toBeCloseTo(225 * 0.45359237, 9);
  });

  it('leaves a rule that adds nothing alone', () => {
    const zero = rule({ type: 'percent', value: 0, fallbackType: null });
    expect(suggest(zero, [], 40, 'kg', 2.5).suggestedKg).toBe(40);
  });
});

describe('suggest: the other rules (FR-3.5, C-8)', () => {
  it('AC-66: fixed rules add +5 kg to squat and +2.5 kg to bench', () => {
    const squat = rule({ type: 'fixed', value: 5, valueLb: 10, fallbackType: null });
    const bench = rule({ type: 'fixed', value: 2.5, valueLb: 5, fallbackType: null });
    expect(suggest(squat, [], 120, 'kg', 2.5)).toEqual({
      suggestedKg: 125,
      source: 'fixed',
      isFallback: false,
      sourceSetId: null,
    });
    expect(suggest(bench, [], 80, 'kg', 2.5).suggestedKg).toBe(82.5);
  });

  it('C-8: a pound user’s fixed rule adds pounds and rounds in pounds', () => {
    // 100 kg = 220.46 lb; + 10 lb = 230.46 lb → 230 lb.
    const squat = rule({ type: 'fixed', value: 5, valueLb: 10, fallbackType: null });
    expect(suggest(squat, [], 100, 'lb', 5).suggestedKg).toBeCloseTo(230 * 0.45359237, 9);
  });

  it('falls back to the kilogram value when a rule has no pound value', () => {
    const squat = rule({ type: 'fixed', value: 5, valueLb: null, fallbackType: null });
    // 100 + 5 kg = 231.49 lb → 230 lb.
    expect(suggest(squat, [], 100, 'lb', 5).suggestedKg).toBeCloseTo(230 * 0.45359237, 9);
  });

  it('uses the pound value when a rule has no kilogram value', () => {
    const squat = rule({ type: 'fixed', value: null, valueLb: 10, fallbackType: null });
    expect(suggest(squat, [], 100, 'lb', 5).suggestedKg).toBeCloseTo(230 * 0.45359237, 9);
    // 10 lb = 4.54 kg; 100 + 4.54 = 104.54 → 105 kg.
    expect(suggest(squat, [], 100, 'kg', 2.5).suggestedKg).toBe(105);
    const none = rule({ type: 'fixed', value: null, valueLb: null, fallbackType: null });
    expect(suggest(none, [], 100, 'kg', 2.5).suggestedKg).toBeNull();
  });

  it('applies a percentage rule, rounding ties down (110 × 1.025 = 112.75 → 112.5)', () => {
    const pct = rule({ type: 'percent', value: 0.025, fallbackType: null });
    expect(suggest(pct, [], 110, 'kg', 2.5)).toMatchObject({
      suggestedKg: 112.5,
      source: 'percent',
    });
  });

  it('suggests nothing for a none rule, or a rule with no value', () => {
    expect(suggest(rule({ type: 'none' }), [], 110, 'kg', 2.5)).toEqual({
      suggestedKg: null,
      source: 'none',
      isFallback: false,
      sourceSetId: null,
    });
    expect(suggest(rule({ type: 'percent', value: null }), [], 110, 'kg', 2.5)).toMatchObject({
      suggestedKg: null,
      source: 'none',
    });
  });

  it('labels a missing or none fallback as a fallback that suggests nothing', () => {
    expect(suggest(rule({ fallbackType: null }), [], 110, 'kg', 2.5)).toEqual({
      suggestedKg: null,
      source: 'none',
      isFallback: true,
      sourceSetId: null,
    });
    expect(suggest(rule({ fallbackType: 'fixed', fallbackValue: 5 }), [], 110, 'kg', 2.5)).toEqual({
      suggestedKg: 115,
      source: 'fixed',
      isFallback: true,
      sourceSetId: null,
    });
  });
});

describe('reviewReference (D-26)', () => {
  it('reports the heaviest completed single and the best qualifying estimate, else null', () => {
    const sets = [
      set({ reps: 1, loadKg: 120, rpe: 9 }),
      set({ reps: 1, loadKg: 125, status: 'failed' }),
      set({ reps: 1, loadKg: 130, isWarmup: true }),
      set({ reps: 1, loadKg: 122.5, isTopSet: true, rpe: 9 }), // 122.5 × (1 + 2/30) = 130.67 → 130
    ];
    expect(reviewReference(sets, 'kg', 2.5)).toEqual({
      heaviestSingleKg: 122.5,
      referenceE1rmKg: 130,
    });
    expect(reviewReference([], 'kg', 2.5)).toEqual({
      heaviestSingleKg: null,
      referenceE1rmKg: null,
    });
  });
});

// ── Rules ────────────────────────────────────────────────────────────────────────────────────

const phase = (over: Partial<Phase> = {}): Phase => ({
  id: 'block1',
  templateId: null,
  planId: 'plan',
  sortOrder: 1,
  name: 'Block 1',
  type: 'training',
  reviewMode: 'every_cycle',
  lengthWeeks: 6,
  cycleLengthWeeks: 2,
  volumeFactor: null,
  loadFactor: null,
  rpeCap: null,
  restDaysAtEnd: null,
  hasTestDay: false,
  generatedFromPhaseId: null,
  continuesPhaseId: null,
  continuesOffsetWeeks: null,
  defaultIncreaseType: 'fixed',
  defaultIncreaseValue: 5,
  defaultIncreaseValueLb: 10,
  fallbackIncreaseType: null,
  fallbackIncreaseValue: null,
  fallbackIncreaseValueLb: null,
  ...over,
});

describe('ruleFor (FR-3.5)', () => {
  it('uses a skill’s own rule over the phase default', () => {
    const override: IncreaseRule = {
      id: 'r1',
      phaseId: 'block1',
      skillId: 'skill_bench_press',
      increaseType: 'fixed',
      increaseValue: 2.5,
      increaseValueLb: 5,
      fallbackType: null,
      fallbackValue: null,
      fallbackValueLb: null,
    };
    expect(ruleFor(phase(), [override], 'skill_bench_press')).toEqual({
      type: 'fixed',
      value: 2.5,
      valueLb: 5,
      fallbackType: null,
      fallbackValue: null,
      fallbackValueLb: null,
    });
    expect(ruleFor(phase(), [override], 'skill_back_squat')).toEqual({
      type: 'fixed',
      value: 5,
      valueLb: 10,
      fallbackType: null,
      fallbackValue: null,
      fallbackValueLb: null,
    });
  });
});

// ── Cycles (FR-3.8, FR-3.14, D-5, D-14) ──────────────────────────────────────────────────────

// Beginner Strength's shape: Block 1 (weeks 1–6, cycles 1–3), a deload (week 7), and Block 2,
// Block 1's continuation (weeks 8–13, cycles 4–6). Mon/Wed/Fri from Monday 14 September 2026.
const START = '2026-09-14';
const deload = phase({
  id: 'deload',
  sortOrder: 2,
  name: 'Deload',
  type: 'deload',
  reviewMode: 'none',
  lengthWeeks: 1,
  cycleLengthWeeks: 1,
});
const block2 = phase({
  id: 'block2',
  sortOrder: 3,
  name: 'Block 2',
  continuesPhaseId: 'block1',
  continuesOffsetWeeks: 6,
});
const PHASES = [phase(), deload, block2];

function program(weeks = 13): PlannedWorkout[] {
  const out: PlannedWorkout[] = [];
  for (let week = 1; week <= weeks; week++) {
    const inDeload = week === 7;
    const group = inDeload ? 'deload' : 'block1';
    const intoGroup = week < 7 ? week : week - 1;
    ['mon', 'wed', 'fri'].forEach((day, i) => {
      out.push({
        id: `w${week}-${day}`,
        planId: 'plan',
        phaseId: inDeload ? 'deload' : week < 7 ? 'block1' : 'block2',
        cycleGroupId: group,
        cycleWorkoutId: 'A',
        cycleSlotId: null,
        phaseCycleIndex: inDeload ? 1 : Math.ceil(intoGroup / 2),
        weekIndex: week,
        scheduledDate: addDays(START, 7 * (week - 1) + 2 * i),
        status: 'upcoming',
        sessionId: null,
        skippedAt: null,
      });
    });
  }
  return out;
}

const finishUpTo = (workouts: PlannedWorkout[], week: number): PlannedWorkout[] =>
  workouts.map((w) => (w.weekIndex <= week ? { ...w, status: 'completed' } : w));
const NONE = new Set<string>();

describe('planCycles (D-14)', () => {
  it('lists each cycle once, in plan order, with its first and last week', () => {
    const cycles = planCycles(program());
    expect(cycles.map((c) => [cycleKey(c), c.firstWeek, c.lastWeek, c.workouts.length])).toEqual([
      ['block1#1', 1, 2, 6],
      ['block1#2', 3, 4, 6],
      ['block1#3', 5, 6, 6],
      ['deload#1', 7, 7, 3],
      ['block1#4', 8, 9, 6],
      ['block1#5', 10, 11, 6],
      ['block1#6', 12, 13, 6],
    ]);
  });
});

describe('isCycleResolved (FR-3.8)', () => {
  const cycle = () => planCycles(program())[0]!;
  it('counts completed, skipped and missed workouts as resolved, but not one in progress', () => {
    const c = cycle();
    // Tuesday 29 September: everything in weeks 1–2 is in the past, so missed.
    expect(isCycleResolved(c.workouts, '2026-09-29', NONE)).toBe(true);
    expect(isCycleResolved(c.workouts, '2026-09-25', NONE)).toBe(false);
    expect(isCycleResolved(c.workouts, '2026-09-29', new Set(['w2-fri']))).toBe(false);
    const done = c.workouts.map((w, i) => ({ ...w, status: i % 2 ? 'skipped' : 'completed' }));
    expect(isCycleResolved(done as PlannedWorkout[], START, NONE)).toBe(true);
  });
});

describe('cycleReviewsDue (FR-3.8, D-5)', () => {
  it('creates a review for every finished cycle of an every-cycle phase, and none for the deload', () => {
    const workouts = finishUpTo(program(), 9);
    const due = cycleReviewsDue({
      phases: PHASES,
      workouts,
      today: '2026-11-11',
      inProgressIds: NONE,
      existing: new Set(['block1#1']),
    });
    expect(due.map(cycleKey)).toEqual(['block1#2', 'block1#3', 'block1#4']);
  });

  it('AC-49 Final Review replaces the last Cycle Review: never creates one for cycle 6', () => {
    const workouts = finishUpTo(program(), 13);
    const due = cycleReviewsDue({
      phases: PHASES,
      workouts,
      today: '2026-12-11',
      inProgressIds: NONE,
      existing: new Set(),
    });
    expect(due.map(cycleKey)).toEqual(['block1#1', 'block1#2', 'block1#3', 'block1#4', 'block1#5']);
    expect(programEnded(workouts, '2026-12-11', NONE)).toBe(true);
  });

  it('follows the review mode: none never, end of phase only after the group’s last cycle', () => {
    const workouts = finishUpTo(program(), 11);
    const args = {
      workouts,
      today: '2026-11-30',
      inProgressIds: NONE,
      existing: new Set<string>(),
    };
    const none = [phase({ reviewMode: 'none' }), deload, block2];
    expect(cycleReviewsDue({ ...args, phases: none })).toEqual([]);

    // A 13-week program whose Block 1 ends with an end-of-phase review: cycle 6 is the program's
    // end, so a shorter plan without the continuation is needed to see the review.
    const short = finishUpTo(program(6), 6);
    const endOfPhase = [phase({ reviewMode: 'end_of_phase' })];
    expect(
      cycleReviewsDue({ ...args, workouts: short, today: '2026-10-30', phases: endOfPhase }),
    ).toEqual([]);
    const withDeload = finishUpTo(program(7), 7);
    expect(
      cycleReviewsDue({
        ...args,
        workouts: withDeload,
        today: '2026-11-02',
        phases: [phase({ reviewMode: 'end_of_phase' }), deload],
      }).map(cycleKey),
    ).toEqual(['block1#3']);
  });

  it('ignores a cycle whose group phase is unknown', () => {
    const workouts = finishUpTo(program(), 4);
    expect(
      cycleReviewsDue({
        phases: [deload],
        workouts,
        today: '2026-10-12',
        inProgressIds: NONE,
        existing: new Set(),
      }),
    ).toEqual([]);
  });
});

describe('programEnded (FR-4.14)', () => {
  it('is true once every workout is resolved, and never for an empty schedule', () => {
    expect(programEnded(program(), '2026-12-11', NONE)).toBe(false);
    expect(programEnded(program(), '2026-12-12', NONE)).toBe(true);
    expect(programEnded([], '2026-12-12', NONE)).toBe(false);
  });
});

describe('finalReviewBasis (FR-3.9, D-22)', () => {
  it('uses the final cycle and its group’s rule when the program ends in a training phase', () => {
    const basis = finalReviewBasis(PHASES, program());
    expect(cycleKey(basis.finalCycle!)).toBe('block1#6');
    expect(basis.rulePhaseId).toBe('block1');
    expect(cycleKey(basis.referenceCycle!)).toBe('block1#6');
  });

  it('suggests nothing after a deload or taper, and takes reference figures from the last training cycle', () => {
    const endsInDeload = [phase(), { ...deload, sortOrder: 2 }];
    const basis = finalReviewBasis(endsInDeload, program(7));
    expect(cycleKey(basis.finalCycle!)).toBe('deload#1');
    expect(basis.rulePhaseId).toBeNull();
    expect(cycleKey(basis.referenceCycle!)).toBe('block1#3');
  });

  it('takes no reference figures when no cycle was a training one', () => {
    const onlyDeload = program(7).filter((w) => w.weekIndex === 7);
    expect(finalReviewBasis([{ ...deload, sortOrder: 1 }], onlyDeload)).toMatchObject({
      rulePhaseId: null,
      referenceCycle: null,
    });
  });

  it('has nothing to go on without workouts', () => {
    expect(finalReviewBasis(PHASES, [])).toEqual({
      finalCycle: null,
      rulePhaseId: null,
      referenceCycle: null,
    });
  });
});

describe('AC-50 Review order', () => {
  const review = (id: string, over: Partial<CycleReview>): CycleReview => ({
    id,
    planId: 'plan',
    kind: 'cycle',
    cycleGroupId: 'block1',
    phaseCycleIndex: 1,
    status: 'pending',
    sessionsCompleted: 6,
    sessionsPlanned: 6,
    createdAt: '2026-10-01T09:00:00.000Z',
    completedAt: null,
    ...over,
  });

  it('puts pending reviews oldest cycle first, and the Final Review last (D-6)', () => {
    const reviews = [
      review('final', { kind: 'final', cycleGroupId: null, phaseCycleIndex: null }),
      review('c3', { phaseCycleIndex: 3 }),
      review('c2', { phaseCycleIndex: 2 }),
      review('c1', { phaseCycleIndex: 1, status: 'completed' }),
      review('gone', { cycleGroupId: 'other' }),
    ];
    expect(reviewOrder(reviews, program()).map((r) => r.id)).toEqual(['c2', 'c3', 'gone', 'final']);
    expect(cycleKey(reviews[0]!)).toBe('final');
  });
});

describe('AC-17 Cycle lock', () => {
  const session = (status: 'completed' | 'in_progress', cycle: number) => ({
    status,
    cycleGroupId: 'block1',
    phaseCycleIndex: cycle,
  });
  const current = { cycleGroupId: 'block1', phaseCycleIndex: 2 };

  it('locks the 1RMs for the rest of a cycle once it has a logged session', () => {
    expect(oneRmLock([session('completed', 2)], current)).toBe('this_cycle');
    expect(oneRmLock([session('in_progress', 1)], current)).toBe('this_cycle');
  });

  it('leaves them to reviews between cycles, and open before the first session (FR-3.3b)', () => {
    expect(oneRmLock([session('completed', 1)], current)).toBe('reviews_only');
    expect(oneRmLock([], current)).toBe('open');
    expect(oneRmLock([session('completed', 1)], null)).toBe('reviews_only');
  });
});
