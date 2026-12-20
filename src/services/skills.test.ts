// The Skill Library's services (FR-1.3–1.6, FR-1.9, FR-1.10, D-16, D-49): create, edit and
// archive, with the locks AC-60 describes.
import type { SkillDraft } from '@/core/skills';
import type { Db } from '@/data/db';
import { repositories, type Repositories } from '@/data/repositories';

import { openMigratedTestDb } from '../../test/db/betterSqlite3';
import { idSequence } from '../../test/fixtures/ids';
import { addExercise } from './addExercise';
import { archiveSkill } from './archiveSkill';
import { completeSet } from './completeSet';
import type { ServiceContext } from './context';
import { createPlan } from './createPlan';
import { createSkill } from './createSkill';
import { editBlueprint } from './editBlueprint';
import { finishSession } from './finishSession';
import { markSetFailed } from './markSetFailed';
import { startAdHocSession } from './startAdHocSession';
import { updateSkill } from './updateSkill';

let db: Db;
let r: Repositories;
let ctx: ServiceContext;

beforeEach(async () => {
  db = await openMigratedTestDb();
  r = repositories(db);
  ctx = { today: '2026-09-14', now: '2026-09-14T17:30:00.000Z', newId: idSequence() };
});

afterEach(async () => {
  await db.closeAsync();
});

const LANDMINE: SkillDraft = {
  name: 'Landmine press',
  muscleGroup: 'shoulders',
  secondaryMuscles: ['triceps', 'shoulders'],
  equipment: 'barbell',
  trackingType: 'weight_reps',
  loadConvention: 'total',
  isUnilateral: false,
  isMainLift: false,
  loadIncrementKg: 1.25,
  loadIncrementLb: null,
};

async function created(draft: SkillDraft = LANDMINE): Promise<string> {
  const result = await createSkill(db, draft, ctx);
  if (!result.ok) throw new Error(result.reason);
  return result.skillId;
}

/** Logs one set of the skill in a workout outside any plan, leaving it in progress or finished. */
async function logged(skillId: string, opts: { finish?: boolean; fail?: boolean } = {}) {
  const started = await startAdHocSession(db, {}, ctx);
  if (!started.ok) throw new Error(started.reason);
  const added = await addExercise(db, { sessionId: started.sessionId, skillId }, ctx);
  if (!added.ok) throw new Error(added.reason);
  const [exercise] = await r.sessions.exercises(started.sessionId);
  const setLogId = exercise!.sets[0]!.id;
  if (opts.fail) await markSetFailed(db, { setLogId, failed: true }, ctx);
  else await completeSet(db, { setLogId, reps: 8, loadKg: 40 }, ctx);
  if (opts.finish) await finishSession(db, { sessionId: started.sessionId }, ctx);
  return started.sessionId;
}

/** A draft plan named `name` whose only workout uses the skill. */
async function inPlan(skillId: string, name = 'My plan') {
  const { planId } = await createPlan(db, { name }, ctx);
  const [phase] = await r.blueprints.phasesOfPlan(planId);
  const workout = await editBlueprint(
    db,
    { planId, edit: { kind: 'add_workout', phaseId: phase!.id, name: 'Push' } },
    ctx,
  );
  if (!workout.ok) throw new Error(workout.reason);
  await editBlueprint(
    db,
    { planId, edit: { kind: 'add_exercise', workoutId: workout.createdId!, skillId } },
    ctx,
  );
  return planId;
}

describe('FR-1.3 createSkill', () => {
  it('stores a tidied custom skill', async () => {
    const skillId = await created({ ...LANDMINE, name: '  Landmine   press ' });
    expect(await r.skills.get(skillId)).toEqual({
      id: skillId,
      ...LANDMINE,
      secondaryMuscles: ['triceps'],
      isCustom: true,
      isArchived: false,
      createdAt: ctx.now,
      updatedAt: ctx.now,
    });
  });

  it.each([
    [{ name: ' ' }, 'bad_name'],
    [{ loadIncrementLb: 0 }, 'bad_increment'],
  ] as const)('rejects %o as %s, writing nothing', async (over, reason) => {
    const before = (await r.skills.search({ includeArchived: true })).length;
    expect(await createSkill(db, { ...LANDMINE, ...over }, ctx)).toEqual({ ok: false, reason });
    expect(await r.skills.search({ includeArchived: true })).toHaveLength(before);
  });

  it('D-49: refuses a name another skill has, ignoring case and spaces', async () => {
    // The clash names the skill already there, as it is stored.
    expect(await createSkill(db, { ...LANDMINE, name: 'back  SQUAT' }, ctx)).toEqual({
      ok: false,
      reason: 'name_taken',
      name: 'Back squat',
    });
  });

  it('D-49: points to an archived skill with the name instead', async () => {
    await r.skills.update('skill_plank', { isArchived: true });
    expect(await createSkill(db, { ...LANDMINE, name: 'plank' }, ctx)).toEqual({
      ok: false,
      reason: 'name_archived',
      name: 'Plank',
    });
  });

  it('FR-1.9: a skill that can’t be %-based is never stored as a main lift', async () => {
    const skillId = await created({ ...LANDMINE, loadConvention: 'per_side', isMainLift: true });
    expect(await r.skills.get(skillId)).toMatchObject({
      loadConvention: 'per_side',
      isMainLift: false,
    });
  });
});

describe('AC-60 Skill locks after logging', () => {
  it('locks tracking type and load convention, lets the rest change, and leaves past sessions as logged', async () => {
    const skillId = await created();
    const sessionId = await logged(skillId, { finish: true });

    for (const changes of [
      { trackingType: 'reps_only' },
      { loadConvention: 'per_side' },
    ] as const) {
      expect(await updateSkill(db, { skillId, changes }, ctx)).toEqual({
        ok: false,
        reason: 'locked',
      });
    }

    const later = { ...ctx, now: '2026-09-20T09:00:00.000Z' };
    expect(
      await updateSkill(
        db,
        {
          skillId,
          changes: {
            name: 'Landmine press (half-kneeling)',
            isUnilateral: true,
            isMainLift: true,
            loadIncrementKg: null,
            loadIncrementLb: 2.5,
          },
        },
        later,
      ),
    ).toEqual({ ok: true });
    expect(await r.skills.get(skillId)).toMatchObject({
      name: 'Landmine press (half-kneeling)',
      trackingType: 'weight_reps',
      loadConvention: 'total',
      isUnilateral: true,
      isMainLift: true,
      loadIncrementKg: null,
      loadIncrementLb: 2.5,
      updatedAt: later.now,
    });

    // The session keeps the snapshot it was logged with (FR-1.10).
    const [exercise] = await r.sessions.exercises(sessionId);
    expect(exercise!.exercise).toMatchObject({
      skillId,
      trackingType: 'weight_reps',
      loadConvention: 'total',
      isUnilateral: false,
      isMainLift: false,
    });
  });

  it('counts a set logged in a workout still in progress, and a failed set', async () => {
    const inProgress = await created();
    const sessionId = await logged(inProgress);
    expect(
      await updateSkill(db, { skillId: inProgress, changes: { trackingType: 'time' } }, ctx),
    ).toEqual({ ok: false, reason: 'locked' });
    await finishSession(db, { sessionId }, ctx);

    const failed = await created({ ...LANDMINE, name: 'Landmine row' });
    await logged(failed, { fail: true });
    expect(
      await updateSkill(db, { skillId: failed, changes: { trackingType: 'time' } }, ctx),
    ).toEqual({ ok: false, reason: 'locked' });
  });

  it('leaves a skill open when its exercise was added but no set was logged', async () => {
    const skillId = await created();
    const started = await startAdHocSession(db, {}, ctx);
    if (!started.ok) throw new Error(started.reason);
    await addExercise(db, { sessionId: started.sessionId, skillId }, ctx);
    expect(
      await updateSkill(db, { skillId, changes: { loadConvention: 'per_side' } }, ctx),
    ).toEqual({ ok: true });
  });
});

describe('D-49 updateSkill', () => {
  it('locks tracking type and load convention while a draft or running plan uses the skill', async () => {
    const skillId = await created();
    const planId = await inPlan(skillId);
    expect(await updateSkill(db, { skillId, changes: { trackingType: 'reps_only' } }, ctx)).toEqual(
      { ok: false, reason: 'locked' },
    );

    // An ended plan no longer holds it.
    await r.plans.update(planId, { status: 'abandoned' });
    expect(await updateSkill(db, { skillId, changes: { trackingType: 'reps_only' } }, ctx)).toEqual(
      { ok: true },
    );
  });

  it('lets a built-in skill change only its increments', async () => {
    expect(
      await updateSkill(
        db,
        { skillId: 'skill_back_squat', changes: { loadIncrementKg: 5, loadIncrementLb: 10 } },
        ctx,
      ),
    ).toEqual({ ok: true });
    expect(await r.skills.get('skill_back_squat')).toMatchObject({
      loadIncrementKg: 5,
      loadIncrementLb: 10,
    });
    expect(
      await updateSkill(db, { skillId: 'skill_back_squat', changes: { name: 'Squat' } }, ctx),
    ).toEqual({ ok: false, reason: 'locked' });
  });

  it('refuses a name another skill has, but keeps its own', async () => {
    const skillId = await created();
    expect(await updateSkill(db, { skillId, changes: { name: 'Front Squat' } }, ctx)).toEqual({
      ok: false,
      reason: 'name_taken',
      name: 'Front squat',
    });
    expect(await updateSkill(db, { skillId, changes: { name: 'landmine PRESS' } }, ctx)).toEqual({
      ok: true,
    });
    expect((await r.skills.get(skillId))?.name).toBe('landmine PRESS');
  });

  it('writes nothing when nothing changes', async () => {
    const skillId = await created();
    await updateSkill(
      db,
      { skillId, changes: { name: 'Landmine press' } },
      {
        ...ctx,
        now: '2026-10-01T00:00:00.000Z',
      },
    );
    expect((await r.skills.get(skillId))?.updatedAt).toBe(ctx.now);
  });

  it('reports a missing skill and a bad value', async () => {
    expect(await updateSkill(db, { skillId: 'nope', changes: {} }, ctx)).toEqual({
      ok: false,
      reason: 'not_found',
    });
    expect(
      await updateSkill(db, { skillId: 'skill_back_squat', changes: { loadIncrementKg: 30 } }, ctx),
    ).toEqual({ ok: false, reason: 'bad_increment' });
  });
});

describe('FR-1.5 archiveSkill', () => {
  it('hides a skill from pickers and brings it back', async () => {
    const later = { ...ctx, now: '2026-09-20T09:00:00.000Z' };
    expect(await archiveSkill(db, { skillId: 'skill_plank', archived: true }, later)).toEqual({
      ok: true,
    });
    expect(await r.skills.get('skill_plank')).toMatchObject({
      isArchived: true,
      updatedAt: later.now,
    });
    expect((await r.skills.search({ query: 'plank' })).map((s) => s.id)).toEqual([]);

    await archiveSkill(db, { skillId: 'skill_plank', archived: false }, ctx);
    expect((await r.skills.search({ query: 'plank' })).map((s) => s.id)).toEqual(['skill_plank']);
  });

  it('archives a skill a running plan uses; the plan keeps it', async () => {
    const skillId = await created();
    await inPlan(skillId);
    expect(await archiveSkill(db, { skillId, archived: true }, ctx)).toEqual({ ok: true });
    expect(await r.blueprints.openPlanNamesUsingSkill(skillId)).toEqual(['My plan']);
  });

  it('reports a missing skill', async () => {
    expect(await archiveSkill(db, { skillId: 'nope', archived: true }, ctx)).toEqual({
      ok: false,
      reason: 'not_found',
    });
  });
});

describe('D-49 plans that use a skill', () => {
  it('lists each plan once, even when two share a name', async () => {
    const skillId = await created();
    await inPlan(skillId);
    await inPlan(skillId);
    expect(await r.blueprints.openPlanNamesUsingSkill(skillId)).toEqual(['My plan', 'My plan']);
  });
});
