// DESIGN §7.10 — the plan builder's rules (FR-1.9, FR-2.4–2.7, FR-2.11, FR-2.12, FR-2.15, D-19,
// D-20, D-30, D-48).
import {
  allSame,
  canBePercentBased,
  checkRule,
  checkSets,
  cycleNote,
  defaultSets,
  deloadSourcePhaseId,
  fallbackOnlyLifts,
  linkSuperset,
  loadTypesFor,
  moveExercise,
  needsOneRm,
  newTrainingPhase,
  planDeloadLength,
  planDeloadRemoval,
  planGroupLength,
  keptForHistory,
  saveIssues,
  slotsBeyondCycle,
  TOP_SET_DEFAULT,
  unlinkSuperset,
  whereUsed,
  withLoadType,
  withoutSet,
  withSetAdded,
  withStraightSets,
  withTopSet,
  withWarmup,
  type RuleInput,
  type SetInput,
  type SkillShape,
} from './builder';
import { planDraftDeloadInsert } from './deload';
import type {
  CycleExercise,
  CycleSet,
  CycleSlot,
  CycleWorkout,
  IncreaseRule,
  Phase,
  Skill,
} from './types';

const counter = (prefix = 'new') => {
  let n = 0;
  return () => `${prefix}${++n}`;
};

const BARBELL: SkillShape = {
  trackingType: 'weight_reps',
  loadConvention: 'total',
  isMainLift: true,
};
const ROW: SkillShape = { trackingType: 'weight_reps', loadConvention: 'total', isMainLift: false };
const DUMBBELL: SkillShape = {
  trackingType: 'weight_reps',
  loadConvention: 'per_side',
  isMainLift: false,
};
const PULL_UP: SkillShape = {
  trackingType: 'bodyweight_plus_load',
  loadConvention: 'total',
  isMainLift: false,
};
const PUSH_UP: SkillShape = {
  trackingType: 'reps_only',
  loadConvention: 'total',
  isMainLift: false,
};
const PLANK: SkillShape = { trackingType: 'time', loadConvention: 'total', isMainLift: false };
const RUN: SkillShape = {
  trackingType: 'completion_only',
  loadConvention: 'total',
  isMainLift: false,
};

const set = (over: Partial<SetInput> = {}): SetInput => ({
  isWarmup: false,
  repsMin: 5,
  repsMax: 5,
  isAmrap: false,
  targetRpeMin: 7,
  targetRpeMax: 8,
  loadType: 'percent_tm',
  loadPercent: 0.75,
  fixedLoadKg: null,
  targetTimeSec: null,
  ...over,
});

const phase = (over: Partial<Phase> = {}): Phase => ({
  ...newTrainingPhase('block1', 'plan'),
  ...over,
});

const workout = (id: string, phaseId = 'block1', sortOrder = 1): CycleWorkout => ({
  id,
  phaseId,
  name: `Full body ${id}`,
  sortOrder,
  kind: 'normal',
});

const slot = (
  id: string,
  cycleWorkoutId: string,
  week: number,
  weekday: number,
  over: Partial<CycleSlot> = {},
): CycleSlot => ({
  id,
  phaseId: 'block1',
  cycleWorkoutId,
  cycleWeekIndex: week,
  weekday,
  sortOrder: weekday,
  retiredFromGroupWeek: null,
  sourceCycleSlotId: null,
  ...over,
});

const exercise = (id: string, cycleWorkoutId: string, skillId: string, sortOrder = 1) =>
  ({
    id,
    cycleWorkoutId,
    skillId,
    sortOrder,
    supersetGroup: null,
    restSec: null,
    notes: null,
    sourceCycleExerciseId: null,
  }) satisfies CycleExercise;

const stored = (cycleExerciseId: string, input: SetInput, setIndex = 1): CycleSet => ({
  ...input,
  id: `${cycleExerciseId}-s${setIndex}`,
  cycleExerciseId,
  setIndex,
});

describe('newTrainingPhase (FR-2.4, D-48)', () => {
  it('is one 12-week training phase with 2-week cycles and every-cycle reviews', () => {
    expect(newTrainingPhase('p1', 'plan')).toMatchObject({
      id: 'p1',
      planId: 'plan',
      templateId: null,
      sortOrder: 1,
      type: 'training',
      reviewMode: 'every_cycle',
      lengthWeeks: 12,
      cycleLengthWeeks: 2,
      continuesPhaseId: null,
    });
  });

  it('suggests increases from top sets, with a +2.5% fallback (FR-3.5, AC-61)', () => {
    expect(newTrainingPhase('p1', 'plan')).toMatchObject({
      defaultIncreaseType: 'estimated',
      defaultIncreaseValue: null,
      fallbackIncreaseType: 'percent',
      fallbackIncreaseValue: 0.025,
    });
  });
});

describe('load types (FR-1.9, FR-2.4)', () => {
  it('offers %-based loads and top sets only for weight and reps skills loaded in total', () => {
    expect(canBePercentBased(BARBELL)).toBe(true);
    expect(canBePercentBased(DUMBBELL)).toBe(false);
    expect(canBePercentBased(PULL_UP)).toBe(false);
    expect(loadTypesFor(BARBELL)).toEqual(['percent_tm', 'top_set', 'double_progression', 'fixed']);
    expect(loadTypesFor(DUMBBELL)).toEqual(['double_progression', 'fixed']);
  });

  it('offers bodyweight, with added load for weighted bodyweight skills', () => {
    expect(loadTypesFor(PULL_UP)).toEqual(['bodyweight', 'double_progression', 'fixed']);
    expect(loadTypesFor(PUSH_UP)).toEqual(['bodyweight']);
    expect(loadTypesFor(PLANK)).toEqual(['bodyweight']);
    expect(loadTypesFor(RUN)).toEqual(['bodyweight']);
  });
});

describe('needsOneRm (FR-3.3)', () => {
  it('is true when any set, warm-ups included, is %-based or a top set', () => {
    expect(needsOneRm([set()])).toBe(true);
    expect(needsOneRm([set({ isWarmup: true }), set({ loadType: 'fixed' })])).toBe(true);
    expect(needsOneRm([TOP_SET_DEFAULT])).toBe(true);
    expect(needsOneRm([set({ loadType: 'double_progression' })])).toBe(false);
    expect(needsOneRm([])).toBe(false);
  });
});

describe('checkRule (FR-3.5, C-8)', () => {
  const rule = (over: Partial<RuleInput>): RuleInput => ({
    type: 'none',
    value: null,
    valueLb: null,
    fallbackType: null,
    fallbackValue: null,
    fallbackValueLb: null,
    ...over,
  });

  it('takes a percentage of more than 0 and up to 20%', () => {
    expect(checkRule(rule({ type: 'percent', value: 0.025 }))).toBe(true);
    expect(checkRule(rule({ type: 'percent', value: 0.2 }))).toBe(true);
    expect(checkRule(rule({ type: 'percent', value: 0 }))).toBe(false);
    expect(checkRule(rule({ type: 'percent', value: 0.25 }))).toBe(false);
    expect(checkRule(rule({ type: 'percent', value: null }))).toBe(false);
    expect(checkRule(rule({ type: 'percent', value: 0.025, valueLb: 0.025 }))).toBe(false);
  });

  it('takes a fixed step in either unit or both (C-8)', () => {
    expect(checkRule(rule({ type: 'fixed', value: 2.5, valueLb: 5 }))).toBe(true);
    expect(checkRule(rule({ type: 'fixed', value: 2.5 }))).toBe(true);
    expect(checkRule(rule({ type: 'fixed', valueLb: 5 }))).toBe(true);
    expect(checkRule(rule({ type: 'fixed' }))).toBe(false);
    expect(checkRule(rule({ type: 'fixed', value: 0 }))).toBe(false);
    expect(checkRule(rule({ type: 'fixed', value: 2.5, valueLb: -5 }))).toBe(false);
  });

  it('gives only the estimated rule a fallback', () => {
    expect(checkRule(rule({ type: 'estimated' }))).toBe(true);
    expect(
      checkRule(rule({ type: 'estimated', fallbackType: 'percent', fallbackValue: 0.025 })),
    ).toBe(true);
    expect(checkRule(rule({ type: 'estimated', fallbackType: 'fixed', fallbackValueLb: 10 }))).toBe(
      true,
    );
    expect(checkRule(rule({ type: 'estimated', fallbackType: 'none' }))).toBe(true);
    expect(checkRule(rule({ type: 'estimated', fallbackType: 'none', fallbackValue: 1 }))).toBe(
      false,
    );
    expect(checkRule(rule({ type: 'estimated', fallbackType: 'percent' }))).toBe(false);
    expect(checkRule(rule({ type: 'estimated', value: 0.025 }))).toBe(false);
    expect(
      checkRule(
        rule({ type: 'percent', value: 0.025, fallbackType: 'percent', fallbackValue: 0.025 }),
      ),
    ).toBe(false);
  });

  it('takes no values for "none"', () => {
    expect(checkRule(rule({}))).toBe(true);
    expect(checkRule(rule({ value: 1 }))).toBe(false);
  });
});

describe('defaultSets (FR-1.7)', () => {
  it('gives a main lift 3 × 5 at 75% TM, RPE 7–8', () => {
    expect(defaultSets(BARBELL)).toEqual([set(), set(), set()]);
  });

  it('gives other loaded skills double progression over 8–12 reps', () => {
    const dp = set({
      loadType: 'double_progression',
      loadPercent: null,
      repsMin: 8,
      repsMax: 12,
      targetRpeMin: 7,
      targetRpeMax: 9,
    });
    expect(defaultSets(ROW)).toEqual([dp, dp, dp]);
    expect(defaultSets(DUMBBELL)).toEqual([dp, dp, dp]);
  });

  it('gives bodyweight skills reps, a time or one set to complete', () => {
    const bw = {
      loadType: 'bodyweight' as const,
      loadPercent: null,
      targetRpeMin: null,
      targetRpeMax: null,
    };
    expect(defaultSets(PULL_UP)).toEqual(Array(3).fill(set({ ...bw, repsMin: 8, repsMax: 12 })));
    expect(defaultSets(PUSH_UP)).toEqual(Array(3).fill(set({ ...bw, repsMin: 8, repsMax: 12 })));
    expect(defaultSets(PLANK)).toEqual(
      Array(3).fill(set({ ...bw, repsMin: null, repsMax: null, targetTimeSec: 30 })),
    );
    expect(defaultSets(RUN)).toEqual([set({ ...bw, repsMin: null, repsMax: null })]);
  });

  it('gives every default a set that passes the checks', () => {
    for (const skill of [BARBELL, ROW, DUMBBELL, PULL_UP, PUSH_UP, PLANK, RUN]) {
      expect(checkSets(defaultSets(skill), skill)).toEqual({ ok: true });
    }
  });
});

describe('checkSets (FR-2.4, D-19)', () => {
  const reject = (sets: SetInput[], skill: SkillShape = BARBELL) => checkSets(sets, skill);

  it('needs at least one working set', () => {
    expect(reject([])).toEqual({ ok: false, reason: 'no_working_sets', index: -1 });
    expect(reject([set({ isWarmup: true })])).toEqual({
      ok: false,
      reason: 'no_working_sets',
      index: -1,
    });
  });

  it('refuses a load type the skill can’t use (FR-1.9)', () => {
    expect(reject([set()], DUMBBELL)).toEqual({ ok: false, reason: 'load_type', index: 0 });
    expect(reject([set({ loadType: 'bodyweight', loadPercent: null })])).toMatchObject({
      reason: 'load_type',
    });
  });

  it('checks reps: whole numbers from 1, min no more than max, none for time or completion', () => {
    expect(reject([set({ repsMin: 0 })])).toMatchObject({ reason: 'reps' });
    expect(reject([set({ repsMin: null })])).toMatchObject({ reason: 'reps' });
    expect(reject([set({ repsMax: null })])).toMatchObject({ reason: 'reps' });
    expect(reject([set({ repsMin: 8, repsMax: 6 })])).toMatchObject({ reason: 'reps' });
    expect(reject([set({ repsMin: 2.5, repsMax: 3 })])).toMatchObject({ reason: 'reps' });
    expect(reject([set({ repsMin: 5, repsMax: 101 })])).toMatchObject({ reason: 'reps' });
    const bw = { loadType: 'bodyweight' as const, loadPercent: null };
    expect(reject([set({ ...bw, targetTimeSec: 30 })], PLANK)).toMatchObject({ reason: 'reps' });
    expect(
      reject([set({ ...bw, repsMin: null, repsMax: null, targetTimeSec: 0 })], PLANK),
    ).toMatchObject({ reason: 'time' });
    expect(
      reject([set({ ...bw, repsMin: null, repsMax: null, targetTimeSec: 30 })], RUN),
    ).toMatchObject({ reason: 'time' });
  });

  it('allows AMRAP on working sets only, never on a top set or warm-up', () => {
    expect(reject([set({ isAmrap: true })])).toEqual({ ok: true });
    expect(reject([set({ isAmrap: true, isWarmup: true }), set()])).toMatchObject({
      reason: 'reps',
      index: 0,
    });
    expect(reject([{ ...TOP_SET_DEFAULT, isAmrap: true }])).toMatchObject({ reason: 'top_set' });
  });

  it('checks target RPE: 6–10 in half steps, min no more than max, max needed with a min', () => {
    expect(reject([set({ targetRpeMin: null, targetRpeMax: null })])).toEqual({ ok: true });
    expect(reject([set({ targetRpeMin: null, targetRpeMax: 8 })])).toEqual({ ok: true });
    expect(reject([set({ targetRpeMin: 5.5, targetRpeMax: 8 })])).toMatchObject({ reason: 'rpe' });
    expect(reject([set({ targetRpeMin: 7, targetRpeMax: 10.5 })])).toMatchObject({ reason: 'rpe' });
    expect(reject([set({ targetRpeMin: 7.25, targetRpeMax: 8 })])).toMatchObject({ reason: 'rpe' });
    expect(reject([set({ targetRpeMin: 9, targetRpeMax: 8 })])).toMatchObject({ reason: 'rpe' });
    expect(reject([set({ targetRpeMin: 8, targetRpeMax: null })])).toMatchObject({ reason: 'rpe' });
  });

  it('needs a % of TM for %-based sets and none otherwise', () => {
    expect(reject([set({ loadPercent: null })])).toMatchObject({ reason: 'percent' });
    expect(reject([set({ loadPercent: 0 })])).toMatchObject({ reason: 'percent' });
    expect(reject([set({ loadPercent: 1.25 })])).toMatchObject({ reason: 'percent' });
    expect(reject([set({ loadType: 'fixed', fixedLoadKg: 60 })])).toMatchObject({
      reason: 'percent',
    });
  });

  it('needs a fixed load for fixed sets, negative only for assisted bodyweight skills', () => {
    const fixed = { loadType: 'fixed' as const, loadPercent: null };
    expect(reject([set({ ...fixed, fixedLoadKg: null })])).toMatchObject({ reason: 'fixed_load' });
    expect(reject([set({ ...fixed, fixedLoadKg: -5 })])).toMatchObject({ reason: 'fixed_load' });
    expect(reject([set({ ...fixed, fixedLoadKg: -5 })], PULL_UP)).toEqual({ ok: true });
    expect(reject([set({ fixedLoadKg: 60 })])).toMatchObject({ reason: 'fixed_load' });
  });

  it('keeps a top set to 1–5 reps with a target RPE, and never as a warm-up (D-19)', () => {
    expect(reject([TOP_SET_DEFAULT, set()])).toEqual({ ok: true });
    expect(reject([{ ...TOP_SET_DEFAULT, repsMax: 6 }])).toMatchObject({ reason: 'top_set' });
    expect(reject([{ ...TOP_SET_DEFAULT, targetRpeMin: null, targetRpeMax: null }])).toMatchObject({
      reason: 'top_set',
    });
    expect(reject([{ ...TOP_SET_DEFAULT, isWarmup: true }, set()])).toMatchObject({
      reason: 'top_set',
    });
  });
});

describe('the set editor (§7.10)', () => {
  const warmup = set({ isWarmup: true, loadPercent: 0.5, targetRpeMin: null, targetRpeMax: null });

  it('edits the straight sets together, after the warm-ups and top sets', () => {
    const sets = [warmup, TOP_SET_DEFAULT, set(), set()];
    expect(allSame(sets)).toBe(true);
    const heavier = set({ loadPercent: 0.8, repsMin: 3, repsMax: 3 });
    expect(withStraightSets(sets, heavier, 4)).toEqual([
      warmup,
      TOP_SET_DEFAULT,
      heavier,
      heavier,
      heavier,
      heavier,
    ]);
    expect(withStraightSets([set(), set({ repsMin: 3, repsMax: 3 })], set(), 1)).toEqual([set()]);
  });

  it('knows when the straight sets differ', () => {
    expect(allSame([set(), set({ loadPercent: 0.8 })])).toBe(false);
    expect(allSame([set(), set({ isAmrap: true })])).toBe(false);
    expect(allSame([warmup])).toBe(true);
  });

  it('adds a top set before the working sets: 1–3 reps @ RPE 8 from 97.5% TM', () => {
    expect(TOP_SET_DEFAULT).toEqual(
      set({
        loadType: 'top_set',
        loadPercent: 0.975,
        repsMin: 1,
        repsMax: 3,
        targetRpeMin: 8,
        targetRpeMax: 8,
      }),
    );
    expect(withTopSet([warmup, set(), set()])).toEqual([warmup, TOP_SET_DEFAULT, set(), set()]);
  });

  it('adds a warm-up after the others, at half the first working set', () => {
    expect(withWarmup([set({ loadPercent: 0.8 })])).toEqual([
      set({ isWarmup: true, loadPercent: 0.5, targetRpeMin: null, targetRpeMax: null }),
      set({ loadPercent: 0.8 }),
    ]);
    expect(withWarmup([TOP_SET_DEFAULT, set()])[0]).toEqual(
      set({ isWarmup: true, loadPercent: 0.5, targetRpeMin: null, targetRpeMax: null }),
    );
    const fixed = set({
      loadType: 'fixed',
      loadPercent: null,
      fixedLoadKg: 30,
      repsMin: 10,
      repsMax: 12,
    });
    expect(withWarmup([warmup, fixed])).toEqual([
      warmup,
      {
        ...fixed,
        isWarmup: true,
        fixedLoadKg: 15,
        repsMin: 10,
        repsMax: 10,
        targetRpeMin: null,
        targetRpeMax: null,
      },
      fixed,
    ]);
    const dp = set({
      loadType: 'double_progression',
      loadPercent: null,
      repsMin: 8,
      repsMax: 12,
      isAmrap: true,
    });
    expect(withWarmup([dp])[0]).toEqual({
      ...dp,
      isWarmup: true,
      isAmrap: false,
      repsMax: 8,
      targetRpeMin: null,
      targetRpeMax: null,
    });
  });

  it('adds nothing to an exercise with no working set to copy', () => {
    expect(withWarmup([warmup])).toEqual([warmup]);
  });

  it('removes one set', () => {
    expect(withoutSet([warmup, set(), set({ loadPercent: 0.8 })], 1)).toEqual([
      warmup,
      set({ loadPercent: 0.8 }),
    ]);
  });

  it('adds a copy of the last working set, or of a lone warm-up as a working set', () => {
    const top = TOP_SET_DEFAULT;
    expect(withSetAdded([warmup, top, set()])).toEqual([warmup, top, set(), set()]);
    expect(withSetAdded([warmup])).toEqual([warmup, { ...warmup, isWarmup: false }]);
    expect(withSetAdded([])).toEqual([]);
  });

  it.each([
    [
      'percent_tm',
      set({ loadType: 'fixed', loadPercent: null, fixedLoadKg: 60 }),
      { loadPercent: 0.75 },
    ],
    ['percent_tm', set({ loadType: 'top_set', loadPercent: 0.9 }), { loadPercent: 0.9 }],
    ['fixed', set(), { loadPercent: null, fixedLoadKg: 0 }],
    ['fixed', set({ loadType: 'fixed', loadPercent: null, fixedLoadKg: 60 }), { fixedLoadKg: 60 }],
    ['double_progression', set(), { loadPercent: null }],
    [
      'bodyweight',
      set({ loadType: 'fixed', loadPercent: null, fixedLoadKg: 10 }),
      { fixedLoadKg: null },
    ],
  ] as const)('switches to %s, keeping what still applies', (loadType, from, expected) => {
    expect(withLoadType(from, loadType)).toEqual({
      ...from,
      loadType,
      loadPercent: null,
      fixedLoadKg: null,
      ...expected,
    });
  });

  it('starts a top set from the §7.10 defaults, keeping a percentage', () => {
    expect(withLoadType(set({ repsMin: 8, repsMax: 8, isAmrap: true }), 'top_set')).toEqual({
      ...TOP_SET_DEFAULT,
      loadPercent: 0.75,
    });
    expect(
      withLoadType(set({ loadType: 'fixed', loadPercent: null, fixedLoadKg: 60 }), 'top_set'),
    ).toEqual(TOP_SET_DEFAULT);
  });
});

describe('exercise order and supersets (FR-2.7)', () => {
  const list = (groups: (string | null)[]) =>
    groups.map((g, i) => ({ id: `e${i + 1}`, sortOrder: i + 1, supersetGroup: g }));

  it('moves an exercise one place, and does nothing past either end', () => {
    expect(moveExercise(list([null, null, null]), 'e3', -1).map((e) => e.id)).toEqual([
      'e1',
      'e3',
      'e2',
    ]);
    expect(moveExercise(list([null, null]), 'e1', -1).map((e) => e.id)).toEqual(['e1', 'e2']);
    expect(moveExercise(list([null, null]), 'e2', 1).map((e) => e.id)).toEqual(['e1', 'e2']);
    expect(moveExercise(list([null, null]), 'nope', 1).map((e) => e.sortOrder)).toEqual([1, 2]);
  });

  it('drops an exercise from its superset when a move separates it', () => {
    const moved = moveExercise(list(['g', 'g', 'g', null]), 'e3', 1);
    expect(moved.map((e) => [e.id, e.sortOrder, e.supersetGroup])).toEqual([
      ['e1', 1, 'g'],
      ['e2', 2, 'g'],
      ['e4', 3, null],
      ['e3', 4, null],
    ]);
    // A pair split up leaves nothing linked.
    const pair = moveExercise(list(['g', 'g', null]), 'e2', 1);
    expect(pair.every((e) => e.supersetGroup === null)).toBe(true);
  });

  it('links two or more exercises next to each other, at the first one’s place', () => {
    const linked = linkSuperset(list([null, null, null, null]), ['e4', 'e2'], 'g1');
    expect(linked.map((e) => [e.id, e.sortOrder, e.supersetGroup])).toEqual([
      ['e1', 1, null],
      ['e2', 2, 'g1'],
      ['e4', 3, 'g1'],
      ['e3', 4, null],
    ]);
    expect(linkSuperset(list([null, null]), ['e1'], 'g1').every((e) => !e.supersetGroup)).toBe(
      true,
    );
  });

  it('takes linked exercises out of their old superset', () => {
    const linked = linkSuperset(list(['g', 'g', 'g', null]), ['e3', 'e4'], 'g2');
    expect(linked.map((e) => e.supersetGroup)).toEqual(['g', 'g', 'g2', 'g2']);
  });

  it('unlinks a whole superset', () => {
    expect(unlinkSuperset(list(['g', 'g', 'h', 'h']), 'e2').map((e) => e.supersetGroup)).toEqual([
      null,
      null,
      'h',
      'h',
    ]);
    expect(unlinkSuperset(list([null]), 'e1').map((e) => e.supersetGroup)).toEqual([null]);
  });
});

describe('whereUsed (§7.10, FR-2.15)', () => {
  const slots = [
    slot('a1', 'A', 1, 1),
    slot('a2', 'B', 1, 3),
    slot('a3', 'A', 1, 5),
    slot('b1', 'B', 2, 1),
    slot('b2', 'A', 2, 3),
    slot('b3', 'B', 2, 5),
  ];

  it('names each day by cycle week: "Mon and Fri in week A, Wed in week B"', () => {
    expect(whereUsed('A', slots, 2, 1)).toBe('Mon and Fri in week A, Wed in week B');
    expect(whereUsed('B', slots, 2, 1)).toBe('Wed in week A, Mon and Fri in week B');
  });

  it('lists three or more days with commas, from the week-start day', () => {
    const three = [slot('s1', 'A', 1, 5), slot('s2', 'A', 1, 0), slot('s3', 'A', 1, 3)];
    expect(whereUsed('A', three, 1, 1)).toBe('Wed, Fri and Sun');
    expect(whereUsed('A', three, 1, 0)).toBe('Sun, Wed and Fri');
  });

  it('leaves out retired slots, and says nothing for an unused workout', () => {
    const retired = [slot('s1', 'A', 1, 1, { retiredFromGroupWeek: 3 })];
    expect(whereUsed('A', retired, 2, 1)).toBeNull();
  });
});

describe('cycleNote (FR-2.5)', () => {
  it('counts whole cycles', () => {
    expect(cycleNote(12, 2)).toEqual({ text: '12 training weeks = 6 cycles', partial: false });
    expect(cycleNote(4, 4)).toEqual({ text: '4 training weeks = 1 cycle', partial: false });
  });

  it('names a partial last cycle by its weeks', () => {
    expect(cycleNote(13, 2)).toEqual({
      text: '13 training weeks = 6 cycles plus week A of cycle 7',
      partial: true,
    });
    expect(cycleNote(11, 4)).toEqual({
      text: '11 training weeks = 2 cycles plus weeks A–C of cycle 3',
      partial: true,
    });
    expect(cycleNote(1, 2)).toEqual({ text: '1 training week = week A of cycle 1', partial: true });
  });
});

describe('fallbackOnlyLifts (§7.10 rule check)', () => {
  const rule = (skillId: string, increaseType: IncreaseRule['increaseType']): IncreaseRule => ({
    id: `r-${skillId}`,
    phaseId: 'block1',
    skillId,
    increaseType,
    increaseValue: null,
    increaseValueLb: null,
    fallbackType: null,
    fallbackValue: null,
    fallbackValueLb: null,
  });

  const exercises = [
    { skillId: 'squat', sets: [set(), set()] },
    { skillId: 'bench', sets: [TOP_SET_DEFAULT, set()] },
    { skillId: 'deadlift', sets: [set({ isAmrap: true })] },
    { skillId: 'press', sets: [set({ isWarmup: true, isAmrap: true }), set()] },
    { skillId: 'row', sets: [set({ loadType: 'double_progression', loadPercent: null })] },
  ];

  it('lists the %-based lifts on the estimated rule with no top set or AMRAP set', () => {
    expect(fallbackOnlyLifts(phase(), [], exercises)).toEqual(['press', 'squat']);
  });

  it('follows each lift’s own rule', () => {
    expect(fallbackOnlyLifts(phase(), [rule('squat', 'fixed')], exercises)).toEqual(['press']);
    const fixed = phase({ defaultIncreaseType: 'fixed' });
    expect(fallbackOnlyLifts(fixed, [rule('squat', 'estimated')], exercises)).toEqual(['squat']);
  });

  it('counts a lift’s top set in any of its workouts', () => {
    expect(
      fallbackOnlyLifts(phase(), [], [...exercises, { skillId: 'squat', sets: [TOP_SET_DEFAULT] }]),
    ).toEqual(['press']);
  });
});

describe('saveIssues (§7.10 Save)', () => {
  const skills = new Map<string, SkillShape>([
    ['squat', BARBELL],
    ['curl', DUMBBELL],
  ]);
  const base = {
    phases: [phase()],
    workouts: [workout('A'), workout('B', 'block1', 2)],
    exercises: [exercise('eA', 'A', 'squat'), exercise('eB', 'B', 'squat')],
    sets: [stored('eA', set()), stored('eB', set())],
    slots: [slot('s1', 'A', 1, 1), slot('s2', 'B', 2, 1)],
    skills,
  };

  it('has nothing to say about a complete plan', () => {
    expect(saveIssues(base)).toEqual([]);
  });

  it('needs at least one day', () => {
    expect(saveIssues({ ...base, slots: [] })).toEqual(
      expect.arrayContaining([{ kind: 'no_days' }]),
    );
  });

  it('flags an empty cycle week, an empty workout and an unused one', () => {
    const issues = saveIssues({
      ...base,
      workouts: [...base.workouts, workout('C', 'block1', 3)],
      exercises: [exercise('eA', 'A', 'squat')],
      sets: [stored('eA', set())],
      slots: [
        slot('s1', 'A', 1, 1),
        slot('s2', 'B', 1, 3),
        slot('r', 'B', 2, 1, { retiredFromGroupWeek: 2 }),
      ],
    });
    expect(issues).toEqual([
      { kind: 'empty_week', phaseId: 'block1', cycleWeekIndex: 2 },
      { kind: 'empty_workout', workoutId: 'B' },
      { kind: 'empty_workout', workoutId: 'C' },
      { kind: 'unused_workout', workoutId: 'C' },
    ]);
  });

  it('flags %-based sets on a skill that can’t be %-based (FR-1.9)', () => {
    expect(
      saveIssues({
        ...base,
        exercises: [exercise('eA', 'A', 'curl'), exercise('eB', 'B', 'squat')],
      }),
    ).toEqual([{ kind: 'ineligible_set', exerciseId: 'eA' }]);
  });

  it('checks a deload’s own week, and skips continuations, which have no blueprint', () => {
    const phases = [
      phase({ lengthWeeks: 6 }),
      phase({ id: 'deload', type: 'deload', cycleLengthWeeks: 1, lengthWeeks: 1, sortOrder: 2 }),
      phase({
        id: 'cont',
        sortOrder: 3,
        lengthWeeks: 6,
        continuesPhaseId: 'block1',
        continuesOffsetWeeks: 6,
      }),
    ];
    expect(saveIssues({ ...base, phases })).toEqual([
      { kind: 'empty_week', phaseId: 'deload', cycleWeekIndex: 1 },
    ]);
  });
});

describe('phase length in a draft (FR-2.4, FR-2.11)', () => {
  const split = () => {
    const planned = planDraftDeloadInsert([phase()], 6, 1, counter());
    if (!planned.ok) throw new Error('split failed');
    return planned.phases;
  };

  it('changes the last part of a phase with a deload inside it', () => {
    expect(planGroupLength(split(), 'block1', 14)).toEqual({
      ok: true,
      updates: [{ id: 'new2', patch: { lengthWeeks: 8 } }],
    });
    expect(planGroupLength([phase()], 'block1', 12)).toEqual({ ok: true, updates: [] });
  });

  it('keeps every part at least a week long, and the plan within 52 weeks', () => {
    expect(planGroupLength(split(), 'block1', 6)).toEqual({ ok: false, reason: 'too_short' });
    expect(planGroupLength([phase()], 'block1', 0)).toEqual({ ok: false, reason: 'too_short' });
    expect(planGroupLength(split(), 'block1', 52)).toEqual({ ok: false, reason: 'too_long' });
    expect(planGroupLength([phase()], 'block1', 52)).toMatchObject({ ok: true });
    expect(planGroupLength([phase()], 'nope', 10)).toEqual({ ok: false, reason: 'not_found' });
  });

  it('sets a deload’s length to 1 or 2 weeks within 52 in all', () => {
    const phases = split();
    expect(planDeloadLength(phases, 'new1', 2)).toEqual({
      ok: true,
      updates: [{ id: 'new1', patch: { lengthWeeks: 2 } }],
    });
    expect(planDeloadLength(phases, 'new1', 1)).toEqual({ ok: true, updates: [] });
    expect(planDeloadLength(phases, 'new1', 0)).toEqual({ ok: false, reason: 'too_short' });
    expect(planDeloadLength(phases, 'new1', 3)).toEqual({ ok: false, reason: 'too_long' });
    expect(planDeloadLength(phases, 'block1', 1)).toEqual({ ok: false, reason: 'not_found' });
    expect(planDeloadLength(phases, 'new1', 1.5)).toEqual({ ok: false, reason: 'not_found' });
    const long = phases.map((p) => (p.id === 'new2' ? { ...p, lengthWeeks: 45 } : p));
    expect(planDeloadLength(long, 'new1', 2)).toEqual({ ok: false, reason: 'too_long' });
  });

  it('lists the slots past a shorter cycle', () => {
    const slots = [slot('a', 'A', 1, 1), slot('b', 'A', 2, 1), slot('c', 'A', 3, 1)];
    expect(slotsBeyondCycle(slots, 'block1', 2)).toEqual(['c']);
    expect(slotsBeyondCycle(slots, 'other', 1)).toEqual([]);
  });
});

describe('planDeloadRemoval (D-48)', () => {
  it('joins the continuation back onto the part before the deload', () => {
    const planned = planDraftDeloadInsert([phase()], 6, 1, counter());
    if (!planned.ok) throw new Error('split failed');
    expect(planDeloadRemoval(planned.phases, 'new1')).toEqual({
      ok: true,
      deleteIds: ['new1', 'new2'],
      updates: [{ id: 'block1', patch: { lengthWeeks: 12 } }],
    });
  });

  it('removes a deload at the end of a phase and renumbers what follows', () => {
    const planned = planDraftDeloadInsert([phase()], 12, 1, counter());
    if (!planned.ok) throw new Error('insert failed');
    expect(planDeloadRemoval(planned.phases, 'new1')).toEqual({
      ok: true,
      deleteIds: ['new1'],
      updates: [],
    });

    const twice = planDraftDeloadInsert(planned.phases, 4, 1, counter('x'));
    if (!twice.ok) throw new Error('second insert failed');
    // block1 (4) · x1 deload · x2 (8, continuation) · new1 deload → remove x1.
    expect(planDeloadRemoval(twice.phases, 'x1')).toEqual({
      ok: true,
      deleteIds: ['x1', 'x2'],
      updates: [
        { id: 'block1', patch: { lengthWeeks: 12 } },
        { id: 'new1', patch: { sortOrder: 2 } },
      ],
    });
  });

  it('refuses anything that isn’t a deload', () => {
    expect(planDeloadRemoval([phase()], 'block1')).toEqual({ ok: false, reason: 'not_deload' });
    expect(planDeloadRemoval([phase()], 'nope')).toEqual({ ok: false, reason: 'not_found' });
  });
});

describe('deloadSourcePhaseId (FR-2.12, D-48)', () => {
  it('rebuilds from the original phase of the part it follows', () => {
    const planned = planDraftDeloadInsert([phase()], 6, 1, counter());
    if (!planned.ok) throw new Error('split failed');
    const again = planDraftDeloadInsert(planned.phases, 10, 1, counter('x'));
    if (!again.ok) throw new Error('second split failed');
    // x1 follows the continuation new2, whose blueprint is block1's.
    expect(deloadSourcePhaseId(again.phases, 'x1')).toBe('block1');
  });

  it('falls back to the training phase before it when the link is gone', () => {
    const phases = [
      phase({ lengthWeeks: 6 }),
      phase({ id: 'd', type: 'deload', sortOrder: 2, lengthWeeks: 1, cycleLengthWeeks: 1 }),
    ];
    expect(deloadSourcePhaseId(phases, 'd')).toBe('block1');
    expect(deloadSourcePhaseId(phases, 'block1')).toBeNull();
    expect(deloadSourcePhaseId([phases[1]!], 'd')).toBeNull();
  });
});

describe('keptForHistory (C-5, D-48)', () => {
  it('finds the workouts with no days left that past workouts refer to', () => {
    const workouts = [workout('A'), workout('B'), workout('C'), workout('D')];
    const slots = [
      slot('a', 'A', 1, 1),
      slot('b', 'B', 1, 3, { retiredFromGroupWeek: 4 }),
      slot('d', 'D', 1, 5, { retiredFromGroupWeek: 4 }),
    ];
    // C has never been placed; D has retired slots but nothing refers to it.
    expect(keptForHistory(workouts, slots, new Set(['A', 'B']))).toEqual(['B']);
  });
});

it('types Skill-shaped values as SkillShape', () => {
  const skill: Pick<Skill, keyof SkillShape> = BARBELL;
  expect(skill.isMainLift).toBe(true);
});
