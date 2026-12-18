// A deload inserted in the builder, run end to end: the loads its sessions pre-fill and what it
// leaves alone (FR-2.11, FR-2.12, FR-3.15, D-1, D-23; DESIGN §3.9, §3.12).
import { NEW_PROGRESSION } from '@/core/doubleProgression';
import type { Db } from '@/data/db';
import { repositories, type Repositories } from '@/data/repositories';

import { openMigratedTestDb } from '../../test/db/betterSqlite3';
import { idSequence } from '../../test/fixtures/ids';
import { aPlan, FULL_BODY_AB, sets } from '../../test/fixtures/plans';
import { logAndFinish, on } from '../../test/fixtures/sessions';
import type { ServiceContext } from './context';
import { discardSession } from './discardSession';
import { editBlueprint } from './editBlueprint';
import { insertDeload } from './insertDeload';
import { reconcile } from './reconcile';
import { startPlan } from './startPlan';
import { startSession } from './startSession';

const START = '2026-09-14'; // a Monday
const DELOAD_MONDAY = '2026-10-26'; // week 7
const SQUAT = 'skill_back_squat';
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

/** Squat 4 × 8 @ 70% TM, RPE 8 (TM 100 kg) and a double-progression curl, deload after week 6. */
async function planWithDeload() {
  const built = await aPlan()
    .withWorkouts('Full body A', 'Full body B')
    .withExercises('Full body A', [
      {
        skill: SQUAT,
        sets: sets(4, {
          repsMin: 8,
          repsMax: 8,
          loadPercent: 0.7,
          targetRpeMin: 8,
          targetRpeMax: 8,
        }),
      },
      {
        skill: CURL,
        sets: sets(3, {
          loadType: 'double_progression',
          loadPercent: null,
          repsMin: 8,
          repsMax: 12,
          targetRpeMin: null,
          targetRpeMax: null,
        }),
      },
    ])
    .withExercises('Full body B', [{ skill: 'skill_bench_press', sets: sets(3) }])
    .withSchedule(FULL_BODY_AB)
    .withOneRm(SQUAT, 100)
    .withOneRm('skill_bench_press', 100)
    .build(db);
  const tm = await editBlueprint(
    db,
    { planId: built.planId, edit: { kind: 'plan', tmPercent: 1 } },
    ctx,
  );
  if (!tm.ok) throw new Error(tm.reason);
  const deload = await insertDeload(db, { planId: built.planId, afterWeek: 6 }, ctx);
  if (!deload.ok) throw new Error(deload.reason);
  const started = await startPlan(db, { planId: built.planId, startDate: START }, ctx);
  if (!started.ok) throw new Error(started.reason);
  return { ...built, deloadPhaseId: deload.deloadPhaseId };
}

async function deloadSession(planId: string) {
  const workout = (await r.plannedWorkouts.listByPlan(planId)).find(
    (w) => w.scheduledDate === DELOAD_MONDAY,
  )!;
  const started = await startSession(db, { plannedWorkoutId: workout.id }, on(ctx, DELOAD_MONDAY));
  if (!started.ok) throw new Error(started.reason);
  return { workout, exercises: await r.sessions.exercises(started.sessionId) };
}

describe('AC-30 Deload generation', () => {
  it('shows squat 2 × 8 @ 62.5 kg with an RPE cap of 7, and triggers no Cycle Review', async () => {
    const plan = await planWithDeload();
    const { workout, exercises } = await deloadSession(plan.planId);
    expect(workout).toMatchObject({ weekIndex: 7, phaseId: plan.deloadPhaseId });
    const squat = exercises.find((e) => e.exercise.skillId === SQUAT)!;
    // 70 × 0.9 = 63, rounded to 62.5 kg.
    expect(
      squat.sets.map((s) => [s.prescribedRepsMin, s.prescribedLoadKg, s.targetRpeMax]),
    ).toEqual([
      [8, 62.5, 7],
      [8, 62.5, 7],
    ]);

    await discardSession(db, { sessionId: squat.exercise.sessionId }, ctx);
    await logAndFinish(db, plan.planId, DELOAD_MONDAY, ctx, { [CURL]: { loadKg: 12 } });
    await reconcile(db, on(ctx, '2026-11-03'));
    const reviews = await r.reviews.listByPlan(plan.planId);
    expect(reviews.length).toBeGreaterThan(0);
    expect(reviews.filter((rv) => rv.cycleGroupId === plan.deloadPhaseId)).toEqual([]);
  });
});

describe('AC-53 Deload load for double progression', () => {
  it('pre-fills 14 kg for a 16 kg curl and leaves its track unchanged', async () => {
    const plan = await planWithDeload();
    await r.skills.update(CURL, { loadIncrementKg: 1 });
    const curlId = plan.exerciseIds['Full body A']![1]!;
    const track = {
      ...NEW_PROGRESSION,
      cycleExerciseId: curlId,
      planId: plan.planId,
      workingLoadKg: 16,
      lastReps: [10, 10, 9],
    };
    await r.progression.upsert(track);

    const { exercises } = await deloadSession(plan.planId);
    const curl = exercises.find((e) => e.exercise.skillId === CURL)!;
    // 16 × 0.9 = 14.4, rounded to 14 kg.
    expect(curl.sets.map((s) => s.prescribedLoadKg)).toEqual([14, 14]);

    await discardSession(db, { sessionId: curl.exercise.sessionId }, ctx);
    await logAndFinish(db, plan.planId, DELOAD_MONDAY, ctx);
    expect((await r.progression.getMany([curlId])).get(curlId)).toEqual(track);
  });
});
