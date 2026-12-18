// Cycle Reviews, the Final Review, ending a plan and setting a 1RM between plans (FR-3.4, FR-3.8,
// FR-3.9, FR-3.11, FR-4.14, FR-4.15; DESIGN §3.11, §8.3, §8.6). A squat block on Mon/Wed/Fri from
// Monday 14 September 2026, with 2-week cycles: cycle 2 is weeks 3–4, cycle 3 weeks 5–6.
import { addDays, effectiveStatus, progress, tmKg } from '@/core';
import type { Db } from '@/data/db';
import { repositories, type Repositories } from '@/data/repositories';

import { openMigratedTestDb } from '../../test/db/betterSqlite3';
import { idSequence } from '../../test/fixtures/ids';
import {
  BENCH,
  days,
  squatBlock as squatBlock_,
  SQUAT,
  weeks,
  type SquatBlockOptions,
} from '../../test/fixtures/reviews';
import { logAndFinish, logDay, on, START } from '../../test/fixtures/sessions';
import { completeReview } from './completeReview';
import { completeSet } from './completeSet';
import type { ServiceContext } from './context';
import { createPlanFromTemplate } from './createPlanFromTemplate';
import { doMissedNow } from './doMissedNow';
import { editBlueprint } from './editBlueprint';
import { endPlan } from './endPlan';
import { finishSession } from './finishSession';
import { openReview } from './openReview';
import { reconcile } from './reconcile';
import { startPlan } from './startPlan';
import { startSession } from './startSession';
import { updateOneRm } from './updateOneRm';

let db: Db;
let r: Repositories;
let ctx: ServiceContext;

beforeEach(async () => {
  db = await openMigratedTestDb();
  r = repositories(db);
  ctx = { today: '2026-09-12', now: '2026-09-12T09:00:00.000Z', newId: idSequence('rv') };
});

afterEach(async () => {
  await db.closeAsync();
});

const squatBlock = (options?: SquatBlockOptions) => squatBlock_(db, ctx, options);

const finishAll = async (dates: string[], values = {}) => {
  for (const date of dates) await logAndFinish(db, 'plan', date, ctx, values);
};
const reviews = () => r.reviews.listByPlan('plan');
const cycleReview = async (index: number) => {
  const found = (await reviews()).find((v) => v.kind === 'cycle' && v.phaseCycleIndex === index);
  if (!found) throw new Error(`No review for cycle ${index}`);
  return found;
};
const finalReview = async () => (await reviews()).find((v) => v.kind === 'final') ?? null;
const item = async (reviewId: string, skillId = SQUAT) =>
  (await r.reviews.items(reviewId)).find((i) => i.skillId === skillId)!;
const keepAll = async (reviewId: string, at = ctx) => {
  const done = await completeReview(db, { reviewId, choices: {} }, at);
  if (!done.ok) throw new Error(done.reason);
};
/** The squat working-set loads a session starting on `date` prescribes. */
async function squatLoads(date: string): Promise<(number | null)[]> {
  const workout = (await r.plannedWorkouts.listByPlan('plan')).find(
    (w) => w.scheduledDate === date,
  )!;
  const started = await startSession(db, { plannedWorkoutId: workout.id }, on(ctx, date));
  if (!started.ok) throw new Error(started.reason);
  const [squat] = await r.sessions.exercises(started.sessionId);
  return squat!.sets.filter((s) => !s.isTopSet).map((s) => s.prescribedLoadKg);
}
const loggedSquatLoads = async (sessionId: string) => {
  const [squat] = await r.sessions.exercises(sessionId);
  return squat!.sets.map((s) => s.prescribedLoadKg);
};

describe('AC-14 Cycle Review: increase', () => {
  it('suggests 115 kg after 6/6 sessions, and "Increase all" moves cycle 3’s 80% set to 82.5 kg', async () => {
    await squatBlock();
    await finishAll(weeks(1, 4));
    // Cycle 1's review comes first (D-6).
    await keepAll((await cycleReview(1)).id);

    const review = await cycleReview(2);
    expect(review).toMatchObject({ status: 'pending', sessionsCompleted: 6, sessionsPlanned: 6 });
    expect(await item(review.id)).toMatchObject({
      previousOneRmKg: 110,
      suggestedOneRmKg: 115,
      suggestionSource: 'fixed',
      isFallback: false,
    });
    expect(tmKg(115, 0.9)).toBe(103.5);

    const done = await completeReview(
      db,
      { reviewId: review.id, choices: { [SQUAT]: { decision: 'accepted' } } },
      on(ctx, '2026-10-09', '19:00'),
    );
    expect(done).toEqual({ ok: true, planEnded: false });
    expect(await r.reviews.get(review.id)).toMatchObject({
      status: 'completed',
      completedAt: '2026-10-09T19:00:00.000Z',
    });
    expect(await item(review.id)).toMatchObject({ decision: 'accepted', confirmedOneRmKg: 115 });

    // One history row, effective from cycle 3's first week (week 5).
    const rows = (await r.oneRepMax.listByPlan('plan')).filter((h) => h.source === 'cycle_review');
    expect(rows).toEqual([
      expect.objectContaining({
        skillId: SQUAT,
        oneRmKg: 115,
        effectiveFromWeekIndex: 5,
        cycleReviewId: review.id,
      }),
    ]);
    // Cycle 2 prescribed 80 kg (99 × 0.8 = 79.2); cycle 3 prescribes 82.5 (103.5 × 0.8 = 82.8).
    const cycle2 = (await r.sessions.ofPlan('plan')).at(-1)!;
    expect(await loggedSquatLoads(cycle2.id)).toEqual([80, 80, 80]);
    expect(await squatLoads(days(5)[0]!)).toEqual([82.5, 82.5, 82.5]);
  });
});

describe('AC-14b Cycle Review: keep current', () => {
  it('writes no history row after a 2/6 cycle, and cycle 3 keeps cycle 2’s loads', async () => {
    await squatBlock();
    await finishAll([...weeks(1, 2), ...days(3).slice(0, 2)]);
    // The other four are missed by Monday of week 5, which finishes the cycle.
    const monday = on(ctx, days(5)[0]!, '07:00');
    await reconcile(db, monday);
    await keepAll((await cycleReview(1)).id, monday);
    const review = await cycleReview(2);
    expect(review).toMatchObject({ sessionsCompleted: 2, sessionsPlanned: 6 });
    // FR-3.8: missed sessions never block or change the suggestion.
    expect(await item(review.id)).toMatchObject({ suggestedOneRmKg: 115 });

    await keepAll(review.id, monday);
    expect(await item(review.id)).toMatchObject({ decision: 'kept', confirmedOneRmKg: null });
    expect((await r.oneRepMax.listByPlan('plan')).some((h) => h.source === 'cycle_review')).toBe(
      false,
    );
    expect(await squatLoads(days(5)[0]!)).toEqual([80, 80, 80]);
  });
});

describe('AC-14c Cycle Review: edit', () => {
  it('confirms an edited 117.5 kg (TM 105.75 kg) from the next cycle', async () => {
    await squatBlock();
    await finishAll(weeks(1, 4));
    await keepAll((await cycleReview(1)).id);
    const review = await cycleReview(2);
    const done = await completeReview(
      db,
      { reviewId: review.id, choices: { [SQUAT]: { decision: 'edited', oneRmKg: 117.5 } } },
      ctx,
    );
    expect(done.ok).toBe(true);
    expect(await item(review.id)).toMatchObject({ decision: 'edited', confirmedOneRmKg: 117.5 });
    expect(tmKg(117.5, 0.9)).toBe(105.75);
    // 105.75 × 0.8 = 84.6 → 85.
    expect(await squatLoads(days(5)[0]!)).toEqual([85, 85, 85]);
  });
});

describe('AC-16 Pending review', () => {
  it('leaves sessions logged before a late review on the old loads, and moves only the rest', async () => {
    await squatBlock();
    await finishAll(weeks(1, 4));
    await keepAll((await cycleReview(1)).id);
    const review = await cycleReview(2);

    // The review was dismissed: two cycle 3 sessions are logged on the current values.
    const [mon, wed, fri] = days(5);
    const logged = [];
    for (const date of [mon!, wed!])
      logged.push((await logAndFinish(db, 'plan', date, ctx)).sessionId);
    for (const id of logged) expect(await loggedSquatLoads(id)).toEqual([80, 80, 80]);

    await completeReview(
      db,
      { reviewId: review.id, choices: { [SQUAT]: { decision: 'accepted' } } },
      on(ctx, wed!, '19:00'),
    );
    for (const id of logged) expect(await loggedSquatLoads(id)).toEqual([80, 80, 80]);
    expect(await squatLoads(fri!)).toEqual([82.5, 82.5, 82.5]);
  });
});

describe('AC-50 Review order', () => {
  it('completes the cycle 2 review before cycle 3’s, which then shows 115 kg as current', async () => {
    await squatBlock();
    await finishAll(weeks(1, 6));
    await keepAll((await cycleReview(1)).id);
    const [c2, c3] = [await cycleReview(2), await cycleReview(3)];
    expect(await item(c3.id)).toMatchObject({ previousOneRmKg: 110 });

    expect(await completeReview(db, { reviewId: c3.id, choices: {} }, ctx)).toEqual({
      ok: false,
      reason: 'not_oldest',
    });
    await completeReview(
      db,
      { reviewId: c2.id, choices: { [SQUAT]: { decision: 'edited', oneRmKg: 115 } } },
      ctx,
    );
    expect(await item(c3.id)).toMatchObject({ previousOneRmKg: 115, suggestedOneRmKg: 120 });
  });
});

describe('AC-49 Final Review replaces the last Cycle Review', () => {
  it('creates only the Final Review when the program’s last cycle finishes', async () => {
    await squatBlock({ weeks: 4 });
    await finishAll(weeks(1, 4));
    expect((await reviews()).map((v) => [v.kind, v.phaseCycleIndex, v.status])).toEqual([
      ['cycle', 1, 'pending'],
      ['final', null, 'pending'],
    ]);
    // Every workout is done, so the plan has completed by itself (FR-4.14).
    expect(await r.plans.get('plan')).toMatchObject({ status: 'completed' });
  });
});

describe('D-5 the cycle that ends the program has no Cycle Review', () => {
  it('withdraws a pending one when a builder edit makes its cycle the last (C-5)', async () => {
    await squatBlock({ weeks: 6 });
    await finishAll(weeks(1, 4));
    const at = on(ctx, days(5)[0]!);
    for (const slot of await r.blueprints.slotsOfPlan('plan')) {
      const removed = await editBlueprint(
        db,
        { planId: 'plan', edit: { kind: 'remove_slot', slotId: slot.id } },
        at,
      );
      if (!removed.ok) throw new Error(removed.reason);
    }
    expect((await reviews()).map((v) => [v.kind, v.phaseCycleIndex, v.status])).toEqual([
      ['cycle', 1, 'pending'],
      ['final', null, 'pending'],
    ]);
  });
});

describe('AC-66 Final Review with a fixed rule', () => {
  it('suggests squat 125 kg and bench 82.5 kg from their rules, with no estimate', async () => {
    await squatBlock({ weeks: 2, oneRm: 120, withBench: true });
    await finishAll(weeks(1, 2));
    const final = (await finalReview())!;
    expect(final).toMatchObject({ status: 'pending', sessionsCompleted: 6, sessionsPlanned: 6 });
    expect(await item(final.id, SQUAT)).toMatchObject({
      previousOneRmKg: 120,
      suggestedOneRmKg: 125,
      suggestionSource: 'fixed',
      referenceE1rmKg: null,
    });
    expect(await item(final.id, BENCH)).toMatchObject({
      previousOneRmKg: 80,
      suggestedOneRmKg: 82.5,
      suggestionSource: 'fixed',
      referenceE1rmKg: null,
    });

    const done = await completeReview(
      db,
      { reviewId: final.id, choices: { [SQUAT]: { decision: 'accepted' } } },
      on(ctx, '2026-09-26'),
    );
    expect(done).toEqual({ ok: true, planEnded: true });
    // The confirmed squat 1RM pre-fills the next plan (FR-3.9); bench was kept.
    const latest = await r.oneRepMax.latestBySkill([SQUAT, BENCH]);
    expect(latest.get(SQUAT)).toMatchObject({ oneRmKg: 125, effectiveFromWeekIndex: 3 });
    expect(latest.get(BENCH)).toMatchObject({ oneRmKg: 80 });
  });
});

describe('AC-65 Workout done a day late', () => {
  it('withdraws the cycle 2 review when Friday is done on Saturday, then recreates it with 6/6', async () => {
    await squatBlock({
      withTopSet: true,
      phase: {
        defaultIncreaseType: 'estimated',
        fallbackIncreaseType: 'percent',
        fallbackIncreaseValue: 0.025,
      },
    });
    await finishAll(weeks(1, 2));
    await keepAll((await cycleReview(1)).id);
    const [mon, wed, fri] = days(4);
    await finishAll([...days(3), mon!, wed!]);

    // Saturday: Friday is missed and cycle 2 is finished, with 5 of 6 sessions.
    const saturday = addDays(fri!, 1);
    await reconcile(db, on(ctx, saturday, '08:00'));
    const pending = await cycleReview(2);
    expect(pending).toMatchObject({ sessionsCompleted: 5, sessionsPlanned: 6 });

    const friday = (await r.plannedWorkouts.listByPlan('plan')).find(
      (w) => w.scheduledDate === fri,
    )!;
    const started = await doMissedNow(
      db,
      { plannedWorkoutId: friday.id },
      on(ctx, saturday, '09:00'),
    );
    if (!started.ok) throw new Error(started.reason);
    // The shift reopened the cycle, so the review is withdrawn until the session is finished.
    expect(await r.reviews.get(pending.id)).toBeNull();

    // Saturday's top set: 105 kg × 3 @ RPE 8 → 105 × (1 + 5/30) = 122.5.
    const [squat] = await r.sessions.exercises(started.sessionId);
    for (const s of squat!.sets) {
      const values = s.isTopSet ? { loadKg: 105, reps: 3, rpe: 8 } : { rpe: 8 };
      const done = await completeSet(db, { setLogId: s.id, ...values }, on(ctx, saturday, '09:30'));
      if (!done.ok) throw new Error(done.reason);
    }
    await finishSession(db, { sessionId: started.sessionId }, on(ctx, saturday, '10:00'));

    const recreated = await cycleReview(2);
    expect(recreated).toMatchObject({
      status: 'pending',
      sessionsCompleted: 6,
      sessionsPlanned: 6,
    });
    const top = squat!.sets.find((s) => s.isTopSet)!;
    expect(await item(recreated.id)).toMatchObject({
      suggestedOneRmKg: 122.5,
      suggestionSource: 'estimated',
      sourceSetLogId: top.id,
    });
  });
});

describe('openReview (D-21)', () => {
  it('refreshes a pending review, and says when it has been withdrawn', async () => {
    await squatBlock();
    await finishAll(weeks(1, 2));
    const review = await cycleReview(1);
    expect(await openReview(db, { reviewId: review.id }, on(ctx, days(3)[0]!))).toEqual({
      ok: true,
    });

    // A workout of the cycle reopened (as deleting its session does, C-4) unfinishes the cycle:
    // on Monday 14 September evening it is today's workout again, so the review is withdrawn.
    const [first] = await r.plannedWorkouts.listByPlan('plan');
    await r.plannedWorkouts.update(first!.id, { status: 'upcoming', sessionId: null });
    expect(await openReview(db, { reviewId: review.id }, on(ctx, START, '20:00'))).toEqual({
      ok: false,
      reason: 'not_found',
    });
    expect(await openReview(db, { reviewId: 'nope' }, ctx)).toEqual({
      ok: false,
      reason: 'not_found',
    });
  });

  it('leaves a completed review as it was', async () => {
    await squatBlock();
    await finishAll(weeks(1, 2));
    const review = await cycleReview(1);
    await keepAll(review.id);
    expect(await openReview(db, { reviewId: review.id }, ctx)).toEqual({ ok: true });
  });
});

describe('completeReview: rejections', () => {
  it('rejects an unknown or completed review, an accept with no suggestion and a bad value', async () => {
    await squatBlock({ phase: { defaultIncreaseType: 'none' } });
    await finishAll(weeks(1, 2));
    const review = await cycleReview(1);
    const attempt = (choices: Parameters<typeof completeReview>[1]['choices']) =>
      completeReview(db, { reviewId: review.id, choices }, ctx);

    expect(await completeReview(db, { reviewId: 'nope', choices: {} }, ctx)).toEqual({
      ok: false,
      reason: 'not_found',
    });
    expect(await attempt({ [SQUAT]: { decision: 'accepted' } })).toEqual({
      ok: false,
      reason: 'no_suggestion',
    });
    expect(await attempt({ [SQUAT]: { decision: 'edited', oneRmKg: 0 } })).toEqual({
      ok: false,
      reason: 'bad_value',
    });
    await keepAll(review.id);
    expect(await attempt({})).toEqual({ ok: false, reason: 'not_pending' });
  });
});

describe('AC-68 Ending a plan early', () => {
  it('discards the pending review, creates no Final Review, and leaves later workouts not done', async () => {
    await squatBlock();
    await finishAll(weeks(1, 4));
    await keepAll((await cycleReview(1)).id);
    // Week 5, Wednesday: the cycle 2 review is pending.
    const today = days(5)[1]!;
    expect((await cycleReview(2)).status).toBe('pending');

    expect(await endPlan(db, { planId: 'plan' }, on(ctx, today, '12:00'))).toEqual({ ok: true });
    const plan = (await r.plans.get('plan'))!;
    expect(plan).toMatchObject({
      status: 'abandoned',
      endedOn: today,
      endedAt: `${today}T12:00:00.000Z`,
    });
    expect((await reviews()).map((v) => v.phaseCycleIndex)).toEqual([1]);
    expect(await finalReview()).toBeNull();

    // Monday of week 5 is missed; Wednesday on are "not done" and don't lower adherence.
    const workouts = await r.plannedWorkouts.listByPlan('plan');
    const status = (date: string) =>
      effectiveStatus(
        workouts.find((w) => w.scheduledDate === date)!,
        today,
        plan,
        false,
      );
    expect([status(days(5)[0]!), status(today), status(days(8)[2]!)]).toEqual([
      'missed',
      'not_done',
      'not_done',
    ]);
    const phases = await r.blueprints.phasesOfPlan('plan');
    expect(progress(phases, workouts, today, plan)).toMatchObject({ completed: 12 });

    // Reconcile leaves an ended plan alone.
    await reconcile(db, on(ctx, days(8)[2]!));
    expect(await finalReview()).toBeNull();
  });

  it('refuses a plan that isn’t running, or has a workout in progress', async () => {
    expect(await endPlan(db, { planId: 'nope' }, ctx)).toEqual({ ok: false, reason: 'not_found' });
    await squatBlock();
    await logDay(db, 'plan', START, ctx);
    expect(await endPlan(db, { planId: 'plan' }, on(ctx, START))).toEqual({
      ok: false,
      reason: 'session_in_progress',
    });
    const [session] = await r.sessions.ofPlan('plan');
    await finishSession(db, { sessionId: session!.id }, on(ctx, START, '18:00'));
    await endPlan(db, { planId: 'plan' }, on(ctx, START, '19:00'));
    expect(await endPlan(db, { planId: 'plan' }, ctx)).toEqual({
      ok: false,
      reason: 'not_current',
    });
  });
});

describe('startPlan ends the running plan once confirmed (FR-4.1, §8.1)', () => {
  it('asks first, then ends it and starts the new one', async () => {
    await squatBlock();
    const created = await createPlanFromTemplate(db, { templateId: 'tpl_beginner_strength' }, ctx);
    if (!created.ok) throw new Error(created.reason);
    const oneRms = Object.fromEntries(
      (await r.plans.skills(created.planId)).map((s) => [s.skillId, 100]),
    );
    const next = { planId: created.planId, startDate: '2026-09-21', oneRms };
    const today = on(ctx, '2026-09-19');

    expect(await startPlan(db, next, today)).toEqual({ ok: false, reason: 'plan_already_current' });
    const started = await startPlan(db, { ...next, endCurrent: true }, today);
    expect(started.ok).toBe(true);
    expect(await r.plans.get('plan')).toMatchObject({ status: 'abandoned', endedOn: '2026-09-19' });
    expect(await r.plans.get(created.planId)).toMatchObject({ status: 'active' });
  });

  it('won’t end a plan with a workout in progress', async () => {
    await squatBlock();
    await logDay(db, 'plan', START, ctx);
    const created = await createPlanFromTemplate(db, { templateId: 'tpl_beginner_strength' }, ctx);
    if (!created.ok) throw new Error(created.reason);
    const result = await startPlan(
      db,
      { planId: created.planId, startDate: '2026-09-21', endCurrent: true },
      on(ctx, START),
    );
    expect(result).toEqual({ ok: false, reason: 'session_in_progress' });
    expect(await r.plans.get('plan')).toMatchObject({ status: 'active' });
  });
});

describe('AC-20 Lower a 1RM between programs', () => {
  it('pre-fills the next plan with a bench 1RM of 90 kg (TM 81 kg) after "shoulder injury"', async () => {
    await r.oneRepMax.insert({
      id: 'bench-100',
      skillId: BENCH,
      oneRmKg: 100,
      source: 'manual',
      planId: null,
      effectiveFromWeekIndex: null,
      cycleReviewId: null,
      estimateSessionId: null,
      note: null,
      setAt: '2026-09-01T09:00:00.000Z',
    });
    const done = await updateOneRm(
      db,
      { skillId: BENCH, oneRmKg: 90, note: '  shoulder injury ' },
      ctx,
    );
    expect(done).toEqual({ ok: true });
    expect((await r.oneRepMax.bySkill(BENCH))[0]).toMatchObject({
      oneRmKg: 90,
      source: 'manual',
      planId: null,
      note: 'shoulder injury',
    });

    const created = await createPlanFromTemplate(db, { templateId: 'tpl_beginner_strength' }, ctx);
    if (!created.ok) throw new Error(created.reason);
    const bench = (await r.plans.skills(created.planId)).find((s) => s.skillId === BENCH)!;
    expect(bench.startingOneRmKg).toBe(90);
    expect(tmKg(bench.startingOneRmKg!, 0.9)).toBe(81);
  });

  it('refuses while a plan is running, and an unknown skill or a bad value', async () => {
    expect(await updateOneRm(db, { skillId: 'nope', oneRmKg: 90 }, ctx)).toEqual({
      ok: false,
      reason: 'not_found',
    });
    expect(await updateOneRm(db, { skillId: BENCH, oneRmKg: -1 }, ctx)).toEqual({
      ok: false,
      reason: 'bad_value',
    });
    await squatBlock();
    expect(await updateOneRm(db, { skillId: BENCH, oneRmKg: 90 }, ctx)).toEqual({
      ok: false,
      reason: 'plan_running',
    });
  });
});
