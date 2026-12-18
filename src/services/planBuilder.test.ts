// The plan builder on a draft (DESIGN §7.10, FR-1.7, FR-2.4–2.7, FR-2.12, FR-2.15, D-23, D-48).
import { TOP_SET_DEFAULT, type SetInput } from '@/core/builder';
import type { Db } from '@/data/db';
import { repositories, type Repositories } from '@/data/repositories';

import { openMigratedTestDb } from '../../test/db/betterSqlite3';
import { idSequence } from '../../test/fixtures/ids';
import { aPlan, FULL_BODY_AB, sets, strength } from '../../test/fixtures/plans';
import type { ServiceContext } from './context';
import { createPlan } from './createPlan';
import { duplicateWorkout } from './duplicateWorkout';
import { editBlueprint, type BlueprintEdit } from './editBlueprint';
import { insertDeload } from './insertDeload';
import { removeDeload } from './removeDeload';

const SQUAT = 'skill_back_squat';
const BENCH = 'skill_bench_press';
const ROW = 'skill_barbell_row';
const CURL = 'skill_dumbbell_curl';

let db: Db;
let r: Repositories;
let ctx: ServiceContext;

beforeEach(async () => {
  db = await openMigratedTestDb();
  r = repositories(db);
  ctx = { today: '2026-09-12', now: '2026-09-12T09:00:00.000Z', newId: idSequence() };
});

afterEach(async () => {
  await db.closeAsync();
});

const edit = (planId: string, change: BlueprintEdit) =>
  editBlueprint(db, { planId, edit: change }, ctx);

/** Full body A: squat 3 × 5 @ 75%; B: bench 3 × 5; week A: Mon A, Wed B, Fri A (and B swaps). */
const draft = () =>
  aPlan()
    .withWorkouts('Full body A', 'Full body B')
    .withExercises('Full body A', [{ skill: SQUAT, sets: sets(3) }])
    .withExercises('Full body B', [{ skill: BENCH, sets: sets(3) }])
    .withSchedule(FULL_BODY_AB)
    .build(db);

const slotsOf = async (planId: string, week?: number) =>
  (await r.blueprints.slotsOfPlan(planId)).filter(
    (s) => week === undefined || s.cycleWeekIndex === week,
  );

describe('createPlan (FR-2.4)', () => {
  it('starts a draft with one 12-week phase on 2-week cycles and empty weeks A and B', async () => {
    const created = await createPlan(db, {}, ctx);
    expect(created).toEqual({ ok: true, planId: 'id-1' });
    expect(await r.plans.get('id-1')).toMatchObject({
      name: 'My plan',
      status: 'draft',
      defaultTmPercent: 0.9,
      sourceTemplateId: null,
      startDate: null,
      createdAt: ctx.now,
    });
    const [phase, ...others] = await r.blueprints.phasesOfPlan('id-1');
    expect(others).toEqual([]);
    expect(phase).toMatchObject({ lengthWeeks: 12, cycleLengthWeeks: 2, type: 'training' });
    expect(await r.blueprints.workoutsOfPlan('id-1')).toEqual([]);
  });

  it('estimates increases from top sets, falling back to +2.5% (D-48)', async () => {
    await createPlan(db, { name: 'Strength block' }, ctx);
    expect(await r.plans.get('id-1')).toMatchObject({ name: 'Strength block' });
    expect((await r.blueprints.phasesOfPlan('id-1'))[0]).toMatchObject({
      defaultIncreaseType: 'estimated',
      fallbackIncreaseType: 'percent',
      fallbackIncreaseValue: 0.025,
    });
  });
});

describe('editBlueprint: plan settings (FR-2.4)', () => {
  it('renames the plan and sets its description and TM %', async () => {
    const { planId } = await draft();
    expect(
      await edit(planId, { kind: 'plan', name: ' Strength ', description: 'Three days' }),
    ).toEqual({ ok: true, createdId: null });
    expect(await edit(planId, { kind: 'plan', tmPercent: 0.85 })).toMatchObject({ ok: true });
    expect(await r.plans.get(planId)).toMatchObject({
      name: 'Strength',
      description: 'Three days',
      defaultTmPercent: 0.85,
      updatedAt: ctx.now,
    });
  });

  it('refuses an empty name and a TM % outside 50–100%', async () => {
    const { planId } = await draft();
    for (const change of [
      { kind: 'plan', name: '  ' },
      { kind: 'plan', tmPercent: 0.45 },
      { kind: 'plan', tmPercent: 1.05 },
    ] as const) {
      expect(await edit(planId, change)).toEqual({ ok: false, reason: 'bad_value' });
    }
  });

  it('refuses an unknown plan and a finished one', async () => {
    expect(await edit('nope', { kind: 'plan', name: 'X' })).toEqual({
      ok: false,
      reason: 'not_found',
    });
    const { planId } = await aPlan().withStatus('completed').startingOn('2026-01-05').build(db);
    expect(await edit(planId, { kind: 'plan', name: 'X' })).toEqual({
      ok: false,
      reason: 'plan_ended',
    });
  });
});

describe('editBlueprint: the phase (FR-2.4, FR-2.5, FR-3.5)', () => {
  it('renames it and changes its length, cycle length and review mode', async () => {
    const { planId, phaseId } = await draft();
    const result = await edit(planId, {
      kind: 'phase',
      phaseId,
      name: 'Strength',
      trainingWeeks: 13,
      reviewMode: 'none',
    });
    expect(result).toMatchObject({ ok: true });
    expect(await r.blueprints.phase(phaseId)).toMatchObject({
      name: 'Strength',
      lengthWeeks: 13,
      reviewMode: 'none',
    });
  });

  it('removes the days of cycle weeks a shorter cycle drops', async () => {
    const { planId, phaseId } = await draft();
    expect(await edit(planId, { kind: 'phase', phaseId, cycleLengthWeeks: 1 })).toMatchObject({
      ok: true,
    });
    expect((await slotsOf(planId)).map((s) => s.cycleWeekIndex)).toEqual([1, 1, 1]);
    expect(await edit(planId, { kind: 'phase', phaseId, cycleLengthWeeks: 9 })).toEqual({
      ok: false,
      reason: 'bad_value',
    });
  });

  it('keeps the plan between 1 and 52 weeks', async () => {
    const { planId, phaseId } = await draft();
    expect(await edit(planId, { kind: 'phase', phaseId, trainingWeeks: 0 })).toEqual({
      ok: false,
      reason: 'too_short',
    });
    expect(await edit(planId, { kind: 'phase', phaseId, trainingWeeks: 53 })).toEqual({
      ok: false,
      reason: 'too_long',
    });
  });

  it('sets the phase’s suggested-increase rule', async () => {
    const { planId, phaseId } = await draft();
    const rule = {
      type: 'fixed' as const,
      value: 5,
      valueLb: null,
      fallbackType: null,
      fallbackValue: null,
      fallbackValueLb: null,
    };
    expect(await edit(planId, { kind: 'phase', phaseId, rule })).toMatchObject({ ok: true });
    expect(await r.blueprints.phase(phaseId)).toMatchObject({
      defaultIncreaseType: 'fixed',
      defaultIncreaseValue: 5,
      defaultIncreaseValueLb: null,
      fallbackIncreaseType: null,
    });
    expect(await edit(planId, { kind: 'phase', phaseId, rule: { ...rule, value: null } })).toEqual({
      ok: false,
      reason: 'bad_value',
    });
  });

  it('refuses a continuation or a deload, which are edited through their phase', async () => {
    const { planId } = await draft();
    const split = await insertDeload(db, { planId, afterWeek: 6 }, ctx);
    if (!split.ok) throw new Error('insert failed');
    expect(
      await edit(planId, { kind: 'phase', phaseId: split.continuationPhaseId!, name: 'X' }),
    ).toEqual({ ok: false, reason: 'not_found' });
    expect(await edit(planId, { kind: 'phase', phaseId: split.deloadPhaseId, name: 'X' })).toEqual({
      ok: false,
      reason: 'not_found',
    });
  });
});

describe('editBlueprint: a lift’s own rule (FR-3.5, D-48)', () => {
  it('overrides the phase’s rule for one lift, changes it, and sets it back', async () => {
    const { planId, phaseId } = await draft();
    const rule = {
      type: 'fixed' as const,
      value: 5,
      valueLb: 10,
      fallbackType: null,
      fallbackValue: null,
      fallbackValueLb: null,
    };
    expect(await edit(planId, { kind: 'lift_rule', phaseId, skillId: SQUAT, rule })).toMatchObject({
      ok: true,
    });
    expect(await r.blueprints.increaseRule(phaseId, SQUAT)).toMatchObject({
      increaseType: 'fixed',
      increaseValue: 5,
      increaseValueLb: 10,
    });

    await edit(planId, {
      kind: 'lift_rule',
      phaseId,
      skillId: SQUAT,
      rule: { ...rule, value: 2.5 },
    });
    expect(await r.blueprints.increaseRule(phaseId, SQUAT)).toMatchObject({ increaseValue: 2.5 });

    await edit(planId, { kind: 'lift_rule', phaseId, skillId: SQUAT, rule: null });
    expect(await r.blueprints.increaseRule(phaseId, SQUAT)).toBeNull();
    expect(
      await edit(planId, {
        kind: 'lift_rule',
        phaseId,
        skillId: SQUAT,
        rule: { ...rule, value: 0 },
      }),
    ).toEqual({ ok: false, reason: 'bad_value' });
  });
});

describe('editBlueprint: workouts (FR-2.4, FR-2.15)', () => {
  it('adds a workout after the others, renames it and deletes it with its days', async () => {
    const { planId, phaseId, workoutIds } = await draft();
    const added = await edit(planId, { kind: 'add_workout', phaseId, name: 'Arms' });
    expect(added).toEqual({ ok: true, createdId: 'id-1' });
    expect(await r.blueprints.workout('id-1')).toMatchObject({ name: 'Arms', sortOrder: 3 });

    await edit(planId, { kind: 'rename_workout', workoutId: 'id-1', name: 'Arms and abs' });
    expect(await r.blueprints.workout('id-1')).toMatchObject({ name: 'Arms and abs' });
    expect(await edit(planId, { kind: 'rename_workout', workoutId: 'id-1', name: '' })).toEqual({
      ok: false,
      reason: 'bad_value',
    });

    const workoutA = workoutIds['Full body A']!;
    expect(await edit(planId, { kind: 'delete_workout', workoutId: workoutA })).toMatchObject({
      ok: true,
    });
    expect(await r.blueprints.workout(workoutA)).toBeNull();
    expect((await slotsOf(planId)).some((s) => s.cycleWorkoutId === workoutA)).toBe(false);
  });

  it('refuses a workout of another plan', async () => {
    const { planId } = await draft();
    const other = await aPlan('other').withWorkouts('X').build(db);
    expect(
      await edit(planId, { kind: 'rename_workout', workoutId: other.workoutIds.X!, name: 'Y' }),
    ).toEqual({ ok: false, reason: 'not_found' });
  });

  it('duplicates a workout as an independent, unplaced copy (FR-2.15)', async () => {
    const { planId, workoutIds } = await draft();
    const source = workoutIds['Full body A']!;
    const copied = await duplicateWorkout(db, { planId, workoutId: source }, ctx);
    expect(copied).toEqual({ ok: true, workoutId: 'id-1' });
    expect(await r.blueprints.workout('id-1')).toMatchObject({
      name: 'Full body A (copy)',
      sortOrder: 3,
    });
    const [exercise] = await r.blueprints.exercisesOfWorkout('id-1');
    expect(exercise).toMatchObject({ skillId: SQUAT, sourceCycleExerciseId: null });
    expect(await r.blueprints.setsOfExercise(exercise!.id)).toHaveLength(3);
    expect((await slotsOf(planId)).some((s) => s.cycleWorkoutId === 'id-1')).toBe(false);
    expect(await duplicateWorkout(db, { planId, workoutId: 'nope' }, ctx)).toEqual({
      ok: false,
      reason: 'not_found',
    });
  });
});

describe('editBlueprint: exercises (FR-1.7, FR-2.7)', () => {
  it('adds a skill from the library with its default sets, last in the workout', async () => {
    const { planId, workoutIds } = await draft();
    const workoutId = workoutIds['Full body A']!;
    const added = await edit(planId, { kind: 'add_exercise', workoutId, skillId: ROW });
    expect(added).toEqual({ ok: true, createdId: 'id-1' });
    expect(await r.blueprints.exercise('id-1')).toMatchObject({ skillId: ROW, sortOrder: 2 });
    expect(await r.blueprints.setsOfExercise('id-1')).toEqual([
      expect.objectContaining({ setIndex: 1, loadType: 'double_progression', repsMin: 8 }),
      expect.objectContaining({ setIndex: 2 }),
      expect.objectContaining({ setIndex: 3 }),
    ]);
    expect(await edit(planId, { kind: 'add_exercise', workoutId, skillId: 'nope' })).toEqual({
      ok: false,
      reason: 'skill_not_found',
    });
  });

  it('keeps the plan’s 1RM lifts in step with its %-based exercises (FR-3.3)', async () => {
    const { planId, workoutIds, exerciseIds } = await draft();
    await edit(planId, {
      kind: 'add_exercise',
      workoutId: workoutIds['Full body A']!,
      skillId: BENCH,
    });
    expect((await r.plans.skills(planId)).map((s) => s.skillId)).toEqual([SQUAT, BENCH]);
    await edit(planId, { kind: 'remove_exercise', exerciseId: exerciseIds['Full body A']![0]! });
    expect((await r.plans.skills(planId)).map((s) => s.skillId)).toEqual([BENCH]);
  });

  it('reorders exercises and links and unlinks a superset', async () => {
    const { planId, workoutIds } = await draft();
    const workoutId = workoutIds['Full body A']!;
    const row = (await edit(planId, { kind: 'add_exercise', workoutId, skillId: ROW })) as {
      createdId: string;
    };
    const curl = (await edit(planId, { kind: 'add_exercise', workoutId, skillId: CURL })) as {
      createdId: string;
    };
    const order = async () =>
      (await r.blueprints.exercisesOfWorkout(workoutId)).map((e) => [e.skillId, e.supersetGroup]);

    await edit(planId, { kind: 'move_exercise', exerciseId: curl.createdId, direction: -1 });
    expect(await order()).toEqual([
      [SQUAT, null],
      [CURL, null],
      [ROW, null],
    ]);

    await edit(planId, { kind: 'link_superset', exerciseIds: [row.createdId, curl.createdId] });
    const [first, second, third] = (await order()).map(([, g]) => g);
    expect(first).toBeNull();
    expect(second).not.toBeNull();
    expect(third).toBe(second);

    await edit(planId, { kind: 'unlink_superset', exerciseId: row.createdId });
    expect((await order()).every(([, g]) => g === null)).toBe(true);
    expect(await edit(planId, { kind: 'link_superset', exerciseIds: [row.createdId] })).toEqual({
      ok: false,
      reason: 'bad_value',
    });
  });

  it('sets an exercise’s rest and notes', async () => {
    const { planId, exerciseIds } = await draft();
    const exerciseId = exerciseIds['Full body A']![0]!;
    await edit(planId, {
      kind: 'exercise',
      exerciseId,
      restSec: 150,
      notes: ' Pause at the bottom ',
    });
    expect(await r.blueprints.exercise(exerciseId)).toMatchObject({
      restSec: 150,
      notes: 'Pause at the bottom',
    });
    await edit(planId, { kind: 'exercise', exerciseId, restSec: null, notes: '' });
    expect(await r.blueprints.exercise(exerciseId)).toMatchObject({ restSec: null, notes: null });
    expect(await edit(planId, { kind: 'exercise', exerciseId, restSec: -1 })).toEqual({
      ok: false,
      reason: 'bad_value',
    });
  });

  it('replaces an exercise’s sets, checked against its skill (FR-2.4, FR-1.9)', async () => {
    const { planId, exerciseIds } = await draft();
    const exerciseId = exerciseIds['Full body A']![0]!;
    const backOff: SetInput = {
      ...TOP_SET_DEFAULT,
      loadType: 'percent_tm',
      loadPercent: 0.85,
      repsMin: 3,
      repsMax: 3,
    };
    expect(
      await edit(planId, { kind: 'sets', exerciseId, sets: [TOP_SET_DEFAULT, backOff, backOff] }),
    ).toMatchObject({ ok: true });
    expect(
      (await r.blueprints.setsOfExercise(exerciseId)).map((s) => [s.setIndex, s.loadType]),
    ).toEqual([
      [1, 'top_set'],
      [2, 'percent_tm'],
      [3, 'percent_tm'],
    ]);
    expect(await edit(planId, { kind: 'sets', exerciseId, sets: [] })).toEqual({
      ok: false,
      reason: 'no_working_sets',
    });
  });

  it('refuses %-based sets on a skill that can’t have them (FR-1.9)', async () => {
    const { planId, workoutIds } = await draft();
    const curl = (await edit(planId, {
      kind: 'add_exercise',
      workoutId: workoutIds['Full body A']!,
      skillId: CURL,
    })) as { createdId: string };
    expect(
      await edit(planId, { kind: 'sets', exerciseId: curl.createdId, sets: [TOP_SET_DEFAULT] }),
    ).toEqual({ ok: false, reason: 'load_type' });
  });
});

describe('editBlueprint: the schedule (FR-2.4, FR-2.6, D-20)', () => {
  it('adds, re-days, switches and removes a day', async () => {
    const { planId, phaseId, workoutIds } = await draft();
    const added = await edit(planId, {
      kind: 'add_slot',
      phaseId,
      cycleWeekIndex: 1,
      weekday: 6,
      workoutId: workoutIds['Full body B']!,
    });
    expect(added).toEqual({ ok: true, createdId: 'id-1' });
    expect(await r.blueprints.slot('id-1')).toMatchObject({
      cycleWeekIndex: 1,
      weekday: 6,
      sortOrder: 6,
    });

    await edit(planId, { kind: 'slot_weekday', slotId: 'id-1', weekday: 0 });
    await edit(planId, {
      kind: 'slot_workout',
      slotId: 'id-1',
      workoutId: workoutIds['Full body A']!,
    });
    expect(await r.blueprints.slot('id-1')).toMatchObject({
      weekday: 0,
      cycleWorkoutId: workoutIds['Full body A'],
    });

    await edit(planId, { kind: 'remove_slot', slotId: 'id-1' });
    expect(await r.blueprints.slot('id-1')).toBeNull();
  });

  it('refuses a day outside the cycle, a bad weekday and another phase’s workout', async () => {
    const { planId, phaseId, workoutIds } = await draft();
    const slot = { kind: 'add_slot', phaseId, workoutId: workoutIds['Full body A']! } as const;
    expect(await edit(planId, { ...slot, cycleWeekIndex: 3, weekday: 1 })).toEqual({
      ok: false,
      reason: 'bad_value',
    });
    expect(await edit(planId, { ...slot, cycleWeekIndex: 1, weekday: 7 })).toEqual({
      ok: false,
      reason: 'bad_value',
    });
    const split = await insertDeload(db, { planId, afterWeek: 6 }, ctx);
    if (!split.ok) throw new Error('insert failed');
    expect(
      await edit(planId, { ...slot, phaseId: split.deloadPhaseId, cycleWeekIndex: 1, weekday: 2 }),
    ).toEqual({ ok: false, reason: 'not_found' });
  });

  it('copies one cycle week’s days onto another (FR-2.6)', async () => {
    const { planId, phaseId, workoutIds } = await draft();
    expect(await edit(planId, { kind: 'copy_week', phaseId, from: 1, to: 2 })).toMatchObject({
      ok: true,
    });
    const weekB = await slotsOf(planId, 2);
    expect(weekB.map((s) => [s.weekday, s.cycleWorkoutId])).toEqual([
      [1, workoutIds['Full body A']],
      [3, workoutIds['Full body B']],
      [5, workoutIds['Full body A']],
    ]);
    expect(await edit(planId, { kind: 'copy_week', phaseId, from: 1, to: 1 })).toEqual({
      ok: false,
      reason: 'bad_value',
    });
  });
});

describe('editBlueprint: deloads in a draft (FR-2.12, D-23, D-48)', () => {
  const withDeload = async () => {
    const built = await aPlan()
      .withPhase(strength({ weeks: 12, cycle: 2 }))
      .withWorkouts('Full body A')
      .withExercises('Full body A', [{ skill: SQUAT, sets: sets(4) }])
      .withSchedule({ A: { Mon: 'Full body A', Fri: 'Full body A' }, B: { Wed: 'Full body A' } })
      .build(db);
    const split = await insertDeload(db, { planId: built.planId, afterWeek: 6 }, ctx);
    if (!split.ok) throw new Error('insert failed');
    return { ...built, deloadId: split.deloadPhaseId, continuationId: split.continuationPhaseId! };
  };

  const deloadSetCount = async (deloadId: string) => {
    const blueprint = await r.blueprints.loadBlueprint(deloadId);
    return blueprint!.workouts[0]!.exercises[0]!.sets.length;
  };

  it('sets its length and load factor', async () => {
    const { planId, deloadId } = await withDeload();
    expect(
      await edit(planId, { kind: 'deload', phaseId: deloadId, lengthWeeks: 2, loadFactor: 0.8 }),
    ).toMatchObject({ ok: true });
    expect(await r.blueprints.phase(deloadId)).toMatchObject({ lengthWeeks: 2, loadFactor: 0.8 });
    expect(await edit(planId, { kind: 'deload', phaseId: deloadId, lengthWeeks: 3 })).toEqual({
      ok: false,
      reason: 'too_long',
    });
    expect(await edit(planId, { kind: 'deload', phaseId: deloadId, loadFactor: 0.4 })).toEqual({
      ok: false,
      reason: 'bad_value',
    });
  });

  it('rebuilds its workouts from the training week when the volume or RPE cap changes', async () => {
    const { planId, deloadId } = await withDeload();
    expect(await deloadSetCount(deloadId)).toBe(2); // 4 × 50%
    await edit(planId, { kind: 'deload', phaseId: deloadId, volumeFactor: 0.75, rpeCap: 6 });
    expect(await r.blueprints.phase(deloadId)).toMatchObject({ volumeFactor: 0.75, rpeCap: 6 });
    expect(await deloadSetCount(deloadId)).toBe(3); // 4 × 75%
    const blueprint = await r.blueprints.loadBlueprint(deloadId);
    expect(blueprint!.workouts[0]!.exercises[0]!.sets[0]).toMatchObject({ targetRpeMax: 6 });
    expect(blueprint!.slots).toHaveLength(2); // week A's Mon and Fri
    expect(await edit(planId, { kind: 'deload', phaseId: deloadId, rpeCap: 10.5 })).toEqual({
      ok: false,
      reason: 'bad_value',
    });
  });

  it('refuses a deload edit on a training phase', async () => {
    const { planId, phaseId } = await withDeload();
    expect(await edit(planId, { kind: 'deload', phaseId, lengthWeeks: 1 })).toEqual({
      ok: false,
      reason: 'not_found',
    });
  });

  it('removes a deload and joins the phase back together (D-48)', async () => {
    const { planId, phaseId, deloadId } = await withDeload();
    expect(await removeDeload(db, { planId, deloadPhaseId: deloadId }, ctx)).toEqual({ ok: true });
    const phases = await r.blueprints.phasesOfPlan(planId);
    expect(phases.map((p) => [p.id, p.lengthWeeks, p.sortOrder])).toEqual([[phaseId, 12, 1]]);
    expect(await r.blueprints.workoutsOfPlan(planId)).toHaveLength(1);
    expect(await removeDeload(db, { planId, deloadPhaseId: phaseId }, ctx)).toEqual({
      ok: false,
      reason: 'not_deload',
    });
    expect(await removeDeload(db, { planId: 'nope', deloadPhaseId: deloadId }, ctx)).toEqual({
      ok: false,
      reason: 'not_found',
    });
  });

  it('changes a split phase’s length through its last part', async () => {
    const { planId, phaseId, continuationId } = await withDeload();
    await edit(planId, { kind: 'phase', phaseId, trainingWeeks: 10 });
    expect(await r.blueprints.phase(continuationId)).toMatchObject({ lengthWeeks: 4 });
  });
});
