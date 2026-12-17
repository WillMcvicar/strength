// Schedule changes (DESIGN §3.8, §8.4; FR-4.5–4.7, FR-4.12–4.14, FR-7.6) and reconcile (§2.5).
// Beginner-style Mon/Wed/Fri from Monday 14 September 2026, 12 weeks (test/fixtures/sessions.ts).
import { addDays, type PlannedWorkout } from '@/core';
import type { Db } from '@/data/db';
import { repositories, type Repositories } from '@/data/repositories';

import { openMigratedTestDb } from '../../test/db/betterSqlite3';
import { idSequence } from '../../test/fixtures/ids';
import { aPlan, FULL_BODY_AB, strength } from '../../test/fixtures/plans';
import { aStartedPlan, logAndFinish, on, START } from '../../test/fixtures/sessions';
import type { ServiceContext } from './context';
import { doMissedNow } from './doMissedNow';
import { moveWorkout } from './moveWorkout';
import { reconcile } from './reconcile';
import { shiftSchedule } from './shiftSchedule';
import { skipWorkout } from './skipWorkout';
import { startPlan } from './startPlan';
import { startSession } from './startSession';
import { undoScheduleChange } from './undoScheduleChange';

let db: Db;
let r: Repositories;
let ctx: ServiceContext;
let planId: string;

// Week 3 of the plan.
const W3_MON = '2026-09-28';
const W3_WED = '2026-09-30';
const W3_FRI = '2026-10-02';

beforeEach(async () => {
  db = await openMigratedTestDb();
  r = repositories(db);
  ctx = { today: START, now: `${START}T07:00:00.000Z`, newId: idSequence('sc') };
  ({ planId } = await aStartedPlan(db, ctx));
});

afterEach(async () => {
  await db.closeAsync();
});

const workouts = () => r.plannedWorkouts.listByPlan(planId);
const on_ = async (date: string): Promise<PlannedWorkout> => {
  const found = (await workouts()).filter((w) => w.scheduledDate === date);
  if (found.length !== 1) throw new Error(`${found.length} workouts on ${date}`);
  return found[0]!;
};
const datesById = async () =>
  Object.fromEntries((await workouts()).map((w) => [w.id, w.scheduledDate]));
const endDate = async () =>
  (await workouts()).map((w) => w.scheduledDate).reduce((m, d) => (d > m ? d : m));

describe('AC-11 Push the rest back', () => {
  it('moves Wednesday to Friday, Friday to Sunday and every later workout +2 days', async () => {
    await logAndFinish(db, planId, W3_MON, ctx);
    const today = on(ctx, W3_MON, '19:00');
    const before = await workouts();
    const beforeEnd = await endDate();
    const oneRms = await r.oneRepMax.listByPlan(planId);
    const wed = await on_(W3_WED);
    const fri = await on_(W3_FRI);

    const result = await shiftSchedule(db, { plannedWorkoutId: wed.id, offsetDays: 2 }, today);
    expect(result).toMatchObject({ ok: true, endDate: '2026-12-06' });

    const after = new Map((await workouts()).map((w) => [w.id, w]));
    expect(after.get(wed.id)!.scheduledDate).toBe('2026-10-02');
    expect(after.get(fri.id)!.scheduledDate).toBe('2026-10-04');
    for (const w of before) {
      const now = after.get(w.id)!;
      // Monday (and every earlier workout) is unchanged; everything from Wednesday is +2.
      const expected = w.scheduledDate >= W3_WED ? addDays(w.scheduledDate, 2) : w.scheduledDate;
      expect(now.scheduledDate).toBe(expected);
      // Cycle and week never change with a shift (FR-4.9, FR-3.14).
      expect([now.weekIndex, now.phaseCycleIndex, now.cycleGroupId]).toEqual([
        w.weekIndex,
        w.phaseCycleIndex,
        w.cycleGroupId,
      ]);
    }
    expect(await endDate()).toBe(addDays(beforeEnd, 2));
    expect(await r.oneRepMax.listByPlan(planId)).toEqual(oneRms);

    // Recorded in the schedule history (FR-4.13).
    expect(await r.scheduleChanges.listByPlan(planId)).toEqual([
      expect.objectContaining({
        type: 'shift',
        fromPlannedWorkoutId: wed.id,
        fromWeekIndex: 3,
        offsetDays: 2,
        summary: 'Pushed back 2 days from Wed 30 Sep',
        undoneAt: null,
        payload: {
          changes: expect.arrayContaining([
            { id: wed.id, from: W3_WED, to: '2026-10-02' },
          ]) as unknown,
        },
      }),
    ]);
  });
});

describe('shiftSchedule rejections (FR-4.6)', () => {
  it('rejects a shift that would stack, and changes nothing', async () => {
    // AC-47's case at service level: Friday is skipped, Wednesday can't be pushed onto it.
    const today = on(ctx, W3_MON);
    await skipWorkout(db, { plannedWorkoutId: (await on_(W3_FRI)).id }, today);
    const before = await datesById();
    const result = await shiftSchedule(
      db,
      { plannedWorkoutId: (await on_(W3_WED)).id, offsetDays: 2 },
      today,
    );
    expect(result).toEqual({ ok: false, reason: 'same_day' });
    expect(await datesById()).toEqual(before);
    expect(await r.scheduleChanges.listByPlan(planId)).toEqual([]);
  });

  it('rejects pulling forward before today', async () => {
    const tomorrow = await on_('2026-09-16');
    expect(
      await shiftSchedule(
        db,
        { plannedWorkoutId: tomorrow.id, offsetDays: -2 },
        on(ctx, '2026-09-15'),
      ),
    ).toEqual({ ok: false, reason: 'before_today' });
  });

  it('refuses to move a workout whose session is in progress', async () => {
    const monday = await on_(START);
    const started = await startSession(db, { plannedWorkoutId: monday.id }, ctx);
    expect(started.ok).toBe(true);
    expect(await shiftSchedule(db, { plannedWorkoutId: monday.id, offsetDays: 1 }, ctx)).toEqual({
      ok: false,
      reason: 'session_in_progress',
    });
    expect(await moveWorkout(db, { plannedWorkoutId: monday.id, to: '2026-09-15' }, ctx)).toEqual({
      ok: false,
      reason: 'session_in_progress',
    });
    expect(await skipWorkout(db, { plannedWorkoutId: monday.id }, ctx)).toEqual({
      ok: false,
      reason: 'session_in_progress',
    });
  });

  it('rejects unknown workouts and plans that aren’t active', async () => {
    expect(await shiftSchedule(db, { plannedWorkoutId: 'nope', offsetDays: 1 }, ctx)).toEqual({
      ok: false,
      reason: 'not_found',
    });
    const monday = await on_(START);
    await r.plans.update(planId, { status: 'paused', pausedOn: START });
    expect(await shiftSchedule(db, { plannedWorkoutId: monday.id, offsetDays: 1 }, ctx)).toEqual({
      ok: false,
      reason: 'plan_not_active',
    });
    expect(await skipWorkout(db, { plannedWorkoutId: monday.id }, ctx)).toEqual({
      ok: false,
      reason: 'plan_not_active',
    });
  });
});

describe('AC-48 Move one onto a busy day', () => {
  it('moves only Wednesday’s workout onto Friday, which then has both', async () => {
    const wed = await on_('2026-09-16');
    const fri = await on_('2026-09-18');
    const before = await datesById();

    const result = await moveWorkout(db, { plannedWorkoutId: wed.id, to: '2026-09-18' }, ctx);
    expect(result).toEqual({ ok: true, sharesDayWith: [fri.id] });

    const after = await datesById();
    expect(after[wed.id]).toBe('2026-09-18');
    expect(after[fri.id]).toBe('2026-09-18');
    // Nothing else moved.
    expect({ ...after, [wed.id]: before[wed.id] }).toEqual(before);
    expect(await r.scheduleChanges.listByPlan(planId)).toEqual([
      expect.objectContaining({
        type: 'move',
        fromPlannedWorkoutId: wed.id,
        offsetDays: 2,
        summary: 'Moved Full body B from Wed 16 Sep to Fri 18 Sep',
        payload: { changes: [{ id: wed.id, from: '2026-09-16', to: '2026-09-18' }] },
      }),
    ]);
  });

  it('rejects a move to yesterday', async () => {
    const wed = await on_('2026-09-16');
    expect(
      await moveWorkout(db, { plannedWorkoutId: wed.id, to: '2026-09-14' }, on(ctx, '2026-09-15')),
    ).toEqual({ ok: false, reason: 'before_today' });
    expect(await r.scheduleChanges.listByPlan(planId)).toEqual([]);
  });
});

describe('skipWorkout (FR-4.12)', () => {
  it('marks a missed workout skipped, which is no longer missed, and records no history', async () => {
    const monday = await on_(START);
    const tuesday = on(ctx, '2026-09-15');
    expect(await skipWorkout(db, { plannedWorkoutId: monday.id }, tuesday)).toEqual({ ok: true });
    expect(await r.plannedWorkouts.get(monday.id)).toMatchObject({
      status: 'skipped',
      skippedAt: tuesday.now,
    });
    expect(await skipWorkout(db, { plannedWorkoutId: monday.id }, tuesday)).toEqual({
      ok: false,
      reason: 'not_open',
    });
    expect(await r.scheduleChanges.listByPlan(planId)).toEqual([]);
  });
});

describe('AC-15 Undo', () => {
  it('returns every affected date to its previous value', async () => {
    const before = await datesById();
    const wed = await on_('2026-09-16');
    await shiftSchedule(db, { plannedWorkoutId: wed.id, offsetDays: 2 }, ctx);
    const [change] = await r.scheduleChanges.listByPlan(planId);

    const later = { ...ctx, now: `${START}T07:05:00.000Z` };
    expect(await undoScheduleChange(db, { changeId: change!.id }, later)).toEqual({ ok: true });
    expect(await datesById()).toEqual(before);
    expect((await r.scheduleChanges.listByPlan(planId))[0]).toMatchObject({ undoneAt: later.now });
    // Undone once is enough.
    expect(await undoScheduleChange(db, { changeId: change!.id }, later)).toEqual({
      ok: false,
      reason: 'undone',
    });
  });

  it('undoes a move', async () => {
    const before = await datesById();
    const wed = await on_('2026-09-16');
    await moveWorkout(db, { plannedWorkoutId: wed.id, to: '2026-09-18' }, ctx);
    const [change] = await r.scheduleChanges.listByPlan(planId);
    expect(await undoScheduleChange(db, { changeId: change!.id }, ctx)).toEqual({ ok: true });
    expect(await datesById()).toEqual(before);
  });

  it('only undoes the latest change, and not once a workout it moved is done (C-3)', async () => {
    const wed = await on_('2026-09-16');
    const fri = await on_('2026-09-18');
    await shiftSchedule(db, { plannedWorkoutId: wed.id, offsetDays: 1 }, ctx);
    // Friday is now on Saturday; push it on again. Same instant, so the rowid keeps the order.
    await shiftSchedule(db, { plannedWorkoutId: fri.id, offsetDays: 1 }, ctx);
    const [latest, older] = await r.scheduleChanges.listByPlan(planId);
    expect(latest!.summary).toBe('Pushed back 1 day from Sat 19 Sep');
    expect(await undoScheduleChange(db, { changeId: older!.id }, ctx)).toEqual({
      ok: false,
      reason: 'not_latest',
    });

    await skipWorkout(db, { plannedWorkoutId: fri.id }, ctx);
    expect(await undoScheduleChange(db, { changeId: latest!.id }, ctx)).toEqual({
      ok: false,
      reason: 'workout_done',
    });
    expect(await undoScheduleChange(db, { changeId: 'nope' }, ctx)).toEqual({
      ok: false,
      reason: 'not_found',
    });
  });
});

describe('doMissedNow (DESIGN §8.4)', () => {
  it('moves the missed workout to today with the rest behind it, and starts it', async () => {
    const monday = await on_(START);
    const wed = await on_('2026-09-16');
    const thursday = on(ctx, '2026-09-17');

    const result = await doMissedNow(db, { plannedWorkoutId: monday.id }, thursday);
    if (!result.ok) throw new Error(result.reason);
    expect(await r.plannedWorkouts.get(monday.id)).toMatchObject({ scheduledDate: '2026-09-17' });
    // The other missed workout (Wednesday) moves with it and stays in order (§8.4).
    expect(await r.plannedWorkouts.get(wed.id)).toMatchObject({ scheduledDate: '2026-09-19' });
    expect(await r.sessions.get(result.sessionId)).toMatchObject({
      plannedWorkoutId: monday.id,
      status: 'in_progress',
    });
    expect((await r.scheduleChanges.listByPlan(planId))[0]).toMatchObject({
      type: 'shift',
      offsetDays: 3,
      summary: 'Pushed back 3 days from Mon 14 Sep',
    });
  });

  it('starts a workout dated today without moving anything', async () => {
    const monday = await on_(START);
    const result = await doMissedNow(db, { plannedWorkoutId: monday.id }, ctx);
    expect(result.ok).toBe(true);
    expect(await r.scheduleChanges.listByPlan(planId)).toEqual([]);
  });

  it('leaves the schedule as it was when the workout can’t start', async () => {
    const monday = await on_(START);
    const wed = await on_('2026-09-16');
    const started = await startSession(db, { plannedWorkoutId: monday.id }, ctx);
    expect(started.ok).toBe(true);
    const before = await datesById();
    expect(await doMissedNow(db, { plannedWorkoutId: wed.id }, on(ctx, '2026-09-17'))).toEqual({
      ok: false,
      reason: 'session_in_progress',
    });
    expect(await datesById()).toEqual(before);
  });

  it('rejects a workout that is still to come, or done', async () => {
    const wed = await on_('2026-09-16');
    expect(await doMissedNow(db, { plannedWorkoutId: wed.id }, ctx)).toEqual({
      ok: false,
      reason: 'not_missed',
    });
    expect(await doMissedNow(db, { plannedWorkoutId: 'nope' }, ctx)).toEqual({
      ok: false,
      reason: 'not_found',
    });
  });
});

describe('reconcile (DESIGN §2.5, FR-4.14)', () => {
  it('marks a plan completed once every workout is completed or skipped, and is idempotent', async () => {
    const short = await openMigratedTestDb();
    const s = repositories(short);
    const built = await aPlan('short')
      .startingOn(START)
      .withPhase(strength({ weeks: 1, cycle: 1 }))
      .withWorkouts('Full body A', 'Full body B')
      .withSchedule({ A: FULL_BODY_AB.A })
      .build(short);
    expect((await startPlan(short, { planId: built.planId, startDate: START }, ctx)).ok).toBe(true);
    const [mon, wed, fri] = await s.plannedWorkouts.listByPlan(built.planId);

    await skipWorkout(short, { plannedWorkoutId: mon!.id }, ctx);
    await skipWorkout(short, { plannedWorkoutId: wed!.id }, ctx);
    expect(await s.plans.get(built.planId)).toMatchObject({ status: 'active' });

    const friday = on(ctx, '2026-09-18');
    await skipWorkout(short, { plannedWorkoutId: fri!.id }, friday);
    expect(await s.plans.get(built.planId)).toMatchObject({
      status: 'completed',
      endedAt: friday.now,
      endedOn: '2026-09-18',
    });

    const plan = await s.plans.get(built.planId);
    expect(await reconcile(short, on(ctx, '2026-09-20'))).toEqual({ ok: true });
    expect(await s.plans.get(built.planId)).toEqual(plan);
    await short.closeAsync();
  });

  it('leaves a plan whose last day has passed with missed workouts active (FR-4.14)', async () => {
    expect(await reconcile(db, on(ctx, '2027-01-01'))).toEqual({ ok: true });
    expect(await r.plans.get(planId)).toMatchObject({ status: 'active', endedOn: null });
  });

  it('skips a paused plan (C-2), and does nothing without a plan', async () => {
    await r.plans.update(planId, { status: 'paused', pausedOn: START });
    expect(await reconcile(db, on(ctx, '2027-01-01'))).toEqual({ ok: true });
    expect(await r.plans.get(planId)).toMatchObject({ status: 'paused' });
    const empty = await openMigratedTestDb();
    expect(await reconcile(empty, ctx)).toEqual({ ok: true });
    await empty.closeAsync();
  });
});
