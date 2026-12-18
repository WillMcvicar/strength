// Blueprint edits after the plan starts (FR-2.9, C-5, D-46, D-48), the FR-3.3b 1RM editor, and
// deleting a plan (DESIGN §7.9, SRS §4).
import { NEW_PROGRESSION } from '@/core/doubleProgression';
import type { Db } from '@/data/db';
import { repositories, type Repositories } from '@/data/repositories';

import { openMigratedTestDb } from '../../test/db/betterSqlite3';
import { idSequence } from '../../test/fixtures/ids';
import type { BuiltPlan } from '../../test/fixtures/plans';
import { aStartedPlan, FRI, logDay, MON, on, WED } from '../../test/fixtures/sessions';
import type { ServiceContext } from './context';
import { deletePlan } from './deletePlan';
import { duplicateWorkout } from './duplicateWorkout';
import { editBlueprint, type BlueprintEdit } from './editBlueprint';
import { finishSession } from './finishSession';
import { insertDeload } from './insertDeload';
import { startSession } from './startSession';
import { updatePlanSkill } from './updatePlanSkill';

const SQUAT = 'skill_back_squat';
const DEADLIFT = 'skill_deadlift';
const ROW = 'skill_barbell_row';

let db: Db;
let r: Repositories;
let ctx: ServiceContext;
let plan: BuiltPlan;

beforeEach(async () => {
  db = await openMigratedTestDb();
  r = repositories(db);
  ctx = { today: '2026-09-12', now: '2026-09-12T09:00:00.000Z', newId: idSequence() };
  plan = await aStartedPlan(db, ctx);
});

afterEach(async () => {
  await db.closeAsync();
});

const edit = (change: BlueprintEdit, at = ctx) =>
  editBlueprint(db, { planId: plan.planId, edit: change }, at);

const finishDay = async (date: string) => {
  const sessionId = await logDay(db, plan.planId, date, ctx);
  const finished = await finishSession(db, { sessionId }, on(ctx, date, '18:00'));
  if (!finished.ok) throw new Error(finished.reason);
  return sessionId;
};

const workoutsOf = async (slotId: string) =>
  (await r.plannedWorkouts.listByPlan(plan.planId)).filter((w) => w.cycleSlotId === slotId);

const slotA = (day: 'Mon' | 'Wed' | 'Fri') => plan.slotIds.A![day]!;

describe('FR-2.9 workout edits after the start', () => {
  it('apply to every open appearance, and finished sessions keep what they logged', async () => {
    const monday = await finishDay(MON);
    const squat = plan.exerciseIds['Full body A']![0]!;
    const sets = (await r.blueprints.setsOfExercise(squat)).map(
      ({ id: _id, cycleExerciseId: _e, setIndex: _i, ...s }) => s,
    );
    const working = sets.find((s) => !s.isWarmup)!;
    expect(
      await edit(
        { kind: 'sets', exerciseId: squat, sets: [sets[0]!, ...Array(5).fill(working)] },
        on(ctx, WED),
      ),
    ).toMatchObject({ ok: true });

    const logged = await r.sessions.exercises(monday);
    expect(logged.find((e) => e.exercise.skillId === SQUAT)!.sets).toHaveLength(4);

    const friday = (await workoutsOf(slotA('Fri'))).find((w) => w.scheduledDate === FRI)!;
    const started = await startSession(db, { plannedWorkoutId: friday.id }, on(ctx, FRI));
    if (!started.ok) throw new Error(started.reason);
    const next = await r.sessions.exercises(started.sessionId);
    expect(next.find((e) => e.exercise.skillId === SQUAT)!.sets).toHaveLength(6);
  });
});

describe('C-5 schedule edits after the start', () => {
  it('schedules an added day from the week after the current one', async () => {
    const added = await edit(
      {
        kind: 'add_slot',
        phaseId: plan.phaseId,
        cycleWeekIndex: 1,
        weekday: 6,
        workoutId: plan.workoutIds['Full body B']!,
      },
      on(ctx, WED),
    );
    if (!added.ok) throw new Error(added.reason);
    const rows = await workoutsOf(added.createdId!);
    expect(rows.map((w) => [w.weekIndex, w.scheduledDate])).toEqual([
      [3, '2026-10-03'],
      [5, '2026-10-17'],
      [7, '2026-10-31'],
      [9, '2026-11-14'],
      [11, '2026-11-28'],
    ]);
    expect(rows[0]).toMatchObject({
      cycleWorkoutId: plan.workoutIds['Full body B'],
      status: 'upcoming',
      phaseCycleIndex: 2,
    });
  });

  it('removes a day’s workouts still to do, keeping done and missed ones, and retires it', async () => {
    await finishDay(MON);
    const today = '2026-09-30'; // Wednesday of week 3: week 3's Monday was missed
    expect(await edit({ kind: 'remove_slot', slotId: slotA('Mon') }, on(ctx, today))).toMatchObject(
      { ok: true },
    );
    const kept = await workoutsOf(slotA('Mon'));
    expect(kept.map((w) => [w.weekIndex, w.status])).toEqual([
      [1, 'completed'],
      [3, 'upcoming'],
    ]);
    expect(await r.blueprints.slot(slotA('Mon'))).toMatchObject({ retiredFromGroupWeek: 4 });
    // A retired slot is history: it can't be edited again.
    expect(await edit({ kind: 'remove_slot', slotId: slotA('Mon') }, on(ctx, today))).toEqual({
      ok: false,
      reason: 'not_found',
    });
  });

  it('switches a day’s workouts still to do to another workout, this week’s included (D-48)', async () => {
    await finishDay(MON);
    const today = '2026-09-28'; // Monday of week 3
    const b = plan.workoutIds['Full body B']!;
    await edit({ kind: 'slot_workout', slotId: slotA('Mon'), workoutId: b }, on(ctx, today));
    const rows = await workoutsOf(slotA('Mon'));
    expect(rows.map((w) => [w.weekIndex, w.cycleWorkoutId === b])).toEqual([
      [1, false],
      [3, true],
      [5, true],
      [7, true],
      [9, true],
      [11, true],
    ]);
  });

  it('copies a week onto another from the next week on', async () => {
    const today = '2026-09-22'; // Tuesday of week 2
    expect(
      await edit({ kind: 'copy_week', phaseId: plan.phaseId, from: 1, to: 2 }, on(ctx, today)),
    ).toMatchObject({ ok: true });
    const workouts = await r.plannedWorkouts.listByPlan(plan.planId);
    const week = (n: number) =>
      workouts.filter((w) => w.weekIndex === n).map((w) => [w.scheduledDate, w.cycleWorkoutId]);
    const [a, b] = [plan.workoutIds['Full body A'], plan.workoutIds['Full body B']];
    // Week 2's Monday is past and stays; its Wed and Fri go. Week 4 is week A's days.
    expect(week(2)).toEqual([['2026-09-21', b]]);
    expect(week(4)).toEqual([
      ['2026-10-05', a],
      ['2026-10-07', b],
      ['2026-10-09', a],
    ]);
  });

  it('refuses a change to a workout with a session in progress (D-46)', async () => {
    await logDay(db, plan.planId, MON, ctx);
    const b = plan.workoutIds['Full body B']!;
    for (const change of [
      { kind: 'remove_slot', slotId: slotA('Mon') },
      { kind: 'slot_workout', slotId: slotA('Mon'), workoutId: b },
      { kind: 'delete_workout', workoutId: plan.workoutIds['Full body A']! },
    ] as const) {
      expect(await edit(change, on(ctx, MON))).toEqual({
        ok: false,
        reason: 'session_in_progress',
      });
    }
  });

  it('deletes a workout by retiring its days, keeping it while history refers to it (D-48)', async () => {
    await finishDay(MON);
    const a = plan.workoutIds['Full body A']!;
    expect(await edit({ kind: 'delete_workout', workoutId: a }, on(ctx, '2026-09-15'))).toEqual({
      ok: true,
      createdId: null,
    });
    expect(await r.blueprints.workout(a)).not.toBeNull();
    const left = (await r.plannedWorkouts.listByPlan(plan.planId)).filter(
      (w) => w.cycleWorkoutId === a,
    );
    expect(left.map((w) => [w.scheduledDate, w.status])).toEqual([[MON, 'completed']]);
    // Friday's slot had nothing kept, so it went; Monday's is retired after week 1.
    expect(await r.blueprints.slot(slotA('Fri'))).toBeNull();
    expect(await r.blueprints.slot(slotA('Mon'))).toMatchObject({ retiredFromGroupWeek: 2 });
  });

  it('deletes a workout a day was switched to, keeping that day for the workouts before it', async () => {
    await finishDay(MON);
    const added = await edit(
      { kind: 'add_workout', phaseId: plan.phaseId, name: 'Arms' },
      on(ctx, WED),
    );
    if (!added.ok) throw new Error(added.reason);
    const arms = added.createdId!;
    await edit({ kind: 'slot_workout', slotId: slotA('Mon'), workoutId: arms }, on(ctx, WED));

    expect(await edit({ kind: 'delete_workout', workoutId: arms }, on(ctx, WED))).toEqual({
      ok: true,
      createdId: null,
    });
    expect(await r.blueprints.workout(arms)).toBeNull();
    // Monday's done workout keeps its day, which points at the workout it used again.
    expect(await r.blueprints.slot(slotA('Mon'))).toMatchObject({
      cycleWorkoutId: plan.workoutIds['Full body A'],
      retiredFromGroupWeek: 2,
    });
    expect((await workoutsOf(slotA('Mon'))).map((w) => [w.scheduledDate, w.status])).toEqual([
      [MON, 'completed'],
    ]);
  });

  it('deletes an unused workout outright', async () => {
    const added = await edit({ kind: 'add_workout', phaseId: plan.phaseId, name: 'Arms' });
    if (!added.ok) throw new Error(added.reason);
    await edit({ kind: 'delete_workout', workoutId: added.createdId! });
    expect(await r.blueprints.workout(added.createdId!)).toBeNull();
  });
});

describe('FR-2.9 what a running plan keeps fixed', () => {
  it('refuses changes that move dates: length, cycles, days and deloads (D-23)', async () => {
    expect(await edit({ kind: 'phase', phaseId: plan.phaseId, trainingWeeks: 10 })).toEqual({
      ok: false,
      reason: 'not_draft',
    });
    expect(await edit({ kind: 'slot_weekday', slotId: slotA('Mon'), weekday: 2 })).toEqual({
      ok: false,
      reason: 'not_draft',
    });
    expect(await insertDeload(db, { planId: plan.planId, afterWeek: 6 }, ctx)).toEqual({
      ok: false,
      reason: 'not_draft',
    });
  });

  it('lets TM % and rules change only until the first session (FR-3.3b)', async () => {
    expect(await edit({ kind: 'plan', tmPercent: 0.85 })).toMatchObject({ ok: true });
    await logDay(db, plan.planId, MON, ctx);
    expect(await edit({ kind: 'plan', tmPercent: 0.9 })).toEqual({
      ok: false,
      reason: 'rules_locked',
    });
    expect(
      await edit({ kind: 'lift_rule', phaseId: plan.phaseId, skillId: SQUAT, rule: null }),
    ).toEqual({ ok: false, reason: 'rules_locked' });
    // The name never locks.
    expect(await edit({ kind: 'plan', name: 'Renamed' })).toMatchObject({ ok: true });
  });
});

describe('D-48 new lifts on a running plan', () => {
  it('gives a %-based lift its current 1RM and a double-progression exercise its track', async () => {
    await r.oneRepMax.insert({
      id: 'dl',
      skillId: DEADLIFT,
      oneRmKg: 180,
      source: 'manual',
      planId: null,
      effectiveFromWeekIndex: null,
      cycleReviewId: null,
      estimateSessionId: null,
      note: null,
      setAt: '2026-01-01T00:00:00.000Z',
    });
    const workoutId = plan.workoutIds['Full body A']!;
    await edit({ kind: 'add_exercise', workoutId, skillId: DEADLIFT });
    expect((await r.plans.skills(plan.planId)).find((s) => s.skillId === DEADLIFT)).toMatchObject({
      startingOneRmKg: 180,
    });

    const row = await edit({ kind: 'add_exercise', workoutId, skillId: ROW });
    if (!row.ok) throw new Error(row.reason);
    expect((await r.progression.getMany([row.createdId!])).get(row.createdId!)).toMatchObject({
      workingLoadKg: null,
    });
  });

  it('seeds a duplicate’s tracks from the original’s working loads (FR-2.15)', async () => {
    const workoutId = plan.workoutIds['Full body A']!;
    const row = await edit({ kind: 'add_exercise', workoutId, skillId: ROW });
    if (!row.ok) throw new Error(row.reason);
    await r.progression.upsert({
      ...NEW_PROGRESSION,
      cycleExerciseId: row.createdId!,
      planId: plan.planId,
      workingLoadKg: 50,
      lastReps: [10, 10, 9],
    });
    const copy = await duplicateWorkout(db, { planId: plan.planId, workoutId }, ctx);
    if (!copy.ok) throw new Error(copy.reason);
    const copied = (await r.blueprints.exercisesOfWorkout(copy.workoutId)).find(
      (e) => e.skillId === ROW,
    )!;
    expect((await r.progression.getMany([copied.id])).get(copied.id)).toMatchObject({
      workingLoadKg: 50,
      lastReps: [],
    });
  });
});

describe('FR-3.3b updatePlanSkill', () => {
  const setupRow = async () =>
    (await r.oneRepMax.listByPlan(plan.planId)).filter(
      (h) => h.skillId === SQUAT && h.source === 'plan_setup',
    );

  it('corrects a 1RM and its TM % until the first session', async () => {
    expect(
      await updatePlanSkill(
        db,
        { planId: plan.planId, skillId: SQUAT, oneRmKg: 130, tmPercent: 0.85 },
        on(ctx, MON, '08:00'),
      ),
    ).toEqual({ ok: true });
    expect((await r.plans.skills(plan.planId)).find((s) => s.skillId === SQUAT)).toMatchObject({
      startingOneRmKg: 130,
      tmPercent: 0.85,
    });
    expect(await setupRow()).toEqual([
      expect.objectContaining({ oneRmKg: 130, effectiveFromWeekIndex: 1 }),
    ]);
  });

  it('locks a lift’s 1RM once a session is logged (FR-3.4)', async () => {
    await logDay(db, plan.planId, MON, ctx);
    expect(
      await updatePlanSkill(
        db,
        { planId: plan.planId, skillId: SQUAT, oneRmKg: 130 },
        on(ctx, MON),
      ),
    ).toEqual({ ok: false, reason: 'locked' });
  });

  it('lets a lift with no 1RM get one at any time, from the current cycle (D-48)', async () => {
    await finishDay(MON);
    const workoutId = plan.workoutIds['Full body A']!;
    await edit({ kind: 'add_exercise', workoutId, skillId: DEADLIFT }, on(ctx, WED));
    expect(
      await updatePlanSkill(
        db,
        { planId: plan.planId, skillId: DEADLIFT, oneRmKg: 170 },
        on(ctx, '2026-09-29'),
      ),
    ).toEqual({ ok: true });
    const rows = (await r.oneRepMax.listByPlan(plan.planId)).filter((h) => h.skillId === DEADLIFT);
    // Week 3 is the first week of cycle 2.
    expect(rows).toEqual([
      expect.objectContaining({ oneRmKg: 170, source: 'plan_setup', effectiveFromWeekIndex: 3 }),
    ]);
  });

  it('refuses a bad value, a lift the plan doesn’t have and an unknown plan', async () => {
    const update = (input: { planId: string; skillId: string; oneRmKg: number }) =>
      updatePlanSkill(db, input, ctx);
    expect(await update({ planId: plan.planId, skillId: SQUAT, oneRmKg: 0 })).toEqual({
      ok: false,
      reason: 'bad_value',
    });
    expect(await update({ planId: plan.planId, skillId: ROW, oneRmKg: 50 })).toEqual({
      ok: false,
      reason: 'not_found',
    });
    expect(await update({ planId: 'nope', skillId: SQUAT, oneRmKg: 50 })).toEqual({
      ok: false,
      reason: 'not_found',
    });
  });
});

describe('FR-4.16 deletePlan (§7.9, SRS §4)', () => {
  it('deletes the plan and keeps its sessions, 1RM history and PRs', async () => {
    const sessionId = await finishDay(MON);
    const prs = await r.prs.bySession(sessionId);
    expect(await deletePlan(db, { planId: plan.planId }, on(ctx, WED))).toEqual({ ok: true });
    expect(await r.plans.get(plan.planId)).toBeNull();
    expect(await r.blueprints.phasesOfPlan(plan.planId)).toEqual([]);
    expect(await r.sessions.get(sessionId)).toMatchObject({
      planId: null,
      plannedWorkoutId: null,
    });
    expect(await r.prs.bySession(sessionId)).toEqual(prs);
    const history = await r.oneRepMax.bySkill(SQUAT);
    expect(history.length).toBeGreaterThan(0);
    expect(history.every((h) => h.planId === null)).toBe(true);
  });

  it('is refused while one of its workouts is in progress', async () => {
    await logDay(db, plan.planId, MON, ctx);
    expect(await deletePlan(db, { planId: plan.planId }, on(ctx, MON))).toEqual({
      ok: false,
      reason: 'session_in_progress',
    });
    expect(await deletePlan(db, { planId: 'nope' }, ctx)).toEqual({
      ok: false,
      reason: 'not_found',
    });
  });
});
