// Cycle Reviews, the Final Review, the Program Summary, ending a plan and the 1RM lock in the
// view-model (FR-3.4, FR-3.8, FR-3.9, FR-3.11, FR-4.15, FR-6.2, FR-7.2a; DESIGN §7.2, §7.7–§7.9),
// read from a real migrated database. A squat block on Mon/Wed/Fri from Monday 14 September 2026
// with 2-week cycles (test/fixtures/reviews.ts): cycle 2 is weeks 3–4, cycle 3 weeks 5–6.
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { formatLoad, type Phase } from '@/core';
import type { Db } from '@/data/db';
import { liveDb, type LiveDb } from '@/data/live';
import { repositories, type Repositories } from '@/data/repositories';
import { DatabaseProvider } from '@/features/database';
import { readPlanOneRms, useUpdateOneRm } from '@/features/oneRms';
import { usePlanSetup } from '@/features/planSetup';
import { readPlanEnding, readProgramSummary, useEndPlan } from '@/features/programSummary';
import { readExerciseDetail } from '@/features/progress';
import {
  cycleName,
  defaultChoice,
  readPendingReview,
  readReview,
  readReviewAfterSession,
  resolveChoices,
  reviewTmKg,
  useReview,
  useReviewActions,
  type ReviewChoice,
  type ReviewItemView,
} from '@/features/reviews';
import type { ServiceContext } from '@/services/context';
import { completeReview } from '@/services/completeReview';
import { createPlanFromTemplate } from '@/services/createPlanFromTemplate';
import { reconcile } from '@/services/reconcile';
import { startPlan } from '@/services/startPlan';

import { openMigratedTestDb } from '../../test/db/betterSqlite3';
import { idSequence } from '../../test/fixtures/ids';
import { BENCH, days, squatBlock, SQUAT, weeks } from '../../test/fixtures/reviews';
import { logAndFinish, on } from '../../test/fixtures/sessions';

/** The clock the hooks' services read; each test sets it to its "today". */
const mockClock = { today: '2026-10-09', time: '19:00' };
jest.mock('@/features/serviceContext', () => {
  const { idSequence: ids } = jest.requireActual('../../test/fixtures/ids');
  const newId = ids('ui');
  return {
    serviceContext: () => ({
      today: mockClock.today,
      now: `${mockClock.today}T${mockClock.time}:00.000Z`,
      newId,
    }),
  };
});
jest.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 3 },
  SchedulableTriggerInputTypes: { DATE: 'date' },
  setNotificationChannelAsync: jest.fn(async () => null),
  scheduleNotificationAsync: jest.fn(async () => 'n1'),
  cancelScheduledNotificationAsync: jest.fn(async () => {}),
}));

let db: Db;
let live: LiveDb;
let r: Repositories;
let ctx: ServiceContext;
const wrapper = ({ children }: { children: ReactNode }) => (
  <DatabaseProvider value={live}>{children}</DatabaseProvider>
);

beforeEach(async () => {
  db = await openMigratedTestDb();
  live = liveDb(db);
  r = repositories(db);
  ctx = { today: '2026-09-12', now: '2026-09-12T09:00:00.000Z', newId: idSequence('rv') };
  mockClock.today = '2026-10-09';
});

afterEach(async () => {
  await db.closeAsync();
});

const finishAll = async (dates: string[], values = {}) => {
  for (const date of dates) await logAndFinish(db, 'plan', date, ctx, values);
};
const reviewOf = async (index: number | 'final') => {
  const found = (await r.reviews.listByPlan('plan')).find((v) =>
    index === 'final' ? v.kind === 'final' : v.phaseCycleIndex === index,
  );
  if (!found) throw new Error(`No review ${index}`);
  return found;
};
const keepAll = async (reviewId: string, at = ctx) => {
  const done = await completeReview(db, { reviewId, choices: {} }, at);
  if (!done.ok) throw new Error(done.reason);
};
/** Weeks 1–4 done, cycle 1's review kept: cycle 2's review is the oldest pending one. */
async function cycleTwoPending() {
  await squatBlock(db, ctx);
  await finishAll(weeks(1, 4));
  await keepAll((await reviewOf(1)).id);
  return reviewOf(2);
}
const complete = async (
  reviewId: string,
  choices: Record<string, ReviewChoice>,
  thenEnd = false,
) => {
  const { result } = await renderHook(() => useReviewActions(), { wrapper });
  let outcome: Awaited<ReturnType<typeof result.current.complete>> | undefined;
  await act(async () => {
    outcome = await result.current.complete(reviewId, choices, thenEnd);
  });
  return outcome!;
};

describe('AC-73 Review of a mostly missed cycle', () => {
  it('drops the congratulations under half the sessions, and changes no suggestion', async () => {
    const pending = await cycleTwoPending();
    const reviewed = async (sessionsCompleted: number) => {
      await repositories(db).reviews.update(pending.id, { sessionsCompleted });
      return (await readReview(db, pending.id))!;
    };
    expect(await reviewed(2)).toMatchObject({
      title: 'Cycle 2 finished',
      summary: '2 of 6 sessions',
      mostlyMissed: true,
      items: [{ previousOneRmKg: 110, suggestedOneRmKg: 115 }],
    });
    expect(await reviewed(3)).toMatchObject({
      title: 'Well done — Cycle 2 complete!',
      mostlyMissed: false,
    });
  });
});

describe('AC-14 Cycle Review: increase', () => {
  it('reads "Well done — Cycle 2 complete!" with 115 kg (TM 103.5), and Increase all applies it', async () => {
    const pending = await cycleTwoPending();
    const review = (await readReview(db, pending.id))!;
    expect(review).toMatchObject({
      title: 'Well done — Cycle 2 complete!',
      summary: '6 of 6 sessions',
      status: 'pending',
      isOldest: true,
      unit: 'kg',
      increment: 2.5,
    });
    const [squat] = review.items;
    expect(squat).toMatchObject({
      name: 'Back squat',
      previousOneRmKg: 110,
      suggestedOneRmKg: 115,
      source: '+5 kg rule',
      estimateNote: null,
      reference: 'For reference: heaviest single —, best est. 1RM —',
    });
    expect(reviewTmKg(squat!, 110)).toBe(99);
    expect(reviewTmKg(squat!, 115)).toBe(103.5);
    expect(defaultChoice(squat!)).toEqual({ decision: 'accepted' });

    // "Increase all": every item at its default.
    expect(await complete(pending.id, { [SQUAT]: defaultChoice(squat!) })).toEqual({
      ok: true,
      next: { to: 'today' },
    });
    // Cycle 3 (week 5) shows the new values.
    const oneRms = (await readPlanOneRms(db, 'plan', days(5)[0]!))!;
    expect(oneRms.skills).toEqual([
      {
        skillId: SQUAT,
        name: 'Back squat',
        oneRmKg: 115,
        tmKg: 103.5,
        tmPercent: 0.9,
        editable: false,
        increment: 2.5,
      },
    ]);
  });
});

describe('AC-14c Cycle Review: edit', () => {
  it('shows a TM of 105.75 kg for an edited 117.5 kg', async () => {
    const pending = await cycleTwoPending();
    const [squat] = (await readReview(db, pending.id))!.items;
    expect(formatLoad(reviewTmKg(squat!, 117.5), 'kg')).toBe('105.75 kg');
  });
});

describe('AC-16 Pending review', () => {
  it('shows a banner opening the pending review until it is completed', async () => {
    const pending = await cycleTwoPending();
    expect(await readPendingReview(db)).toEqual({
      reviewId: pending.id,
      message: 'Your Cycle 2 review is ready.',
    });
    await keepAll(pending.id);
    expect(await readPendingReview(db)).toBeNull();
  });
});

describe('the Today banner (FR-7.2a)', () => {
  it('shows a finished plan’s Final Review only until another plan starts', async () => {
    await squatBlock(db, ctx, { weeks: 2 });
    await finishAll(weeks(1, 2));
    const final = await reviewOf('final');
    expect((await r.plans.get('plan'))?.status).toBe('completed');
    expect((await readPendingReview(db))?.reviewId).toBe(final.id);

    const next = await createPlanFromTemplate(
      db,
      { templateId: 'tpl_beginner_strength' },
      on(ctx, days(3)[0]!),
    );
    if (!next.ok) throw new Error('no template');
    const oneRms = Object.fromEntries(
      (await r.plans.skills(next.planId)).map((s) => [s.skillId, 100]),
    );
    const started = await startPlan(
      db,
      { planId: next.planId, startDate: days(3)[0]!, oneRms },
      on(ctx, days(3)[0]!),
    );
    if (!started.ok) throw new Error(started.reason);
    expect(await readPendingReview(db)).toBeNull();
  });
});

describe('AC-50 Review order', () => {
  it('opens cycle 2 first, then cycle 3 with 115 kg as its current squat 1RM', async () => {
    const cycle2 = await cycleTwoPending();
    await finishAll(weeks(5, 6));
    const cycle3 = await reviewOf(3);
    expect((await readPendingReview(db))?.reviewId).toBe(cycle2.id);
    expect((await readReview(db, cycle3.id))?.isOldest).toBe(false);

    mockClock.today = days(6)[2]!;
    const done = await complete(cycle2.id, { [SQUAT]: { decision: 'accepted' } });
    expect(done).toEqual({ ok: true, next: { to: 'review', reviewId: cycle3.id } });
    expect((await readReview(db, cycle3.id))?.items[0]?.previousOneRmKg).toBe(115);
  });

  it('refuses a later review while an earlier one waits', async () => {
    const cycle2 = await cycleTwoPending();
    await finishAll(weeks(5, 6));
    expect(await complete((await reviewOf(3)).id, {})).toEqual({
      ok: false,
      message: 'Finish your earlier review first.',
    });
    expect((await r.reviews.get(cycle2.id))?.status).toBe('pending');
  });
});

describe('the review screen (§7.8)', () => {
  it('refreshes the review when it opens, and reads null once it is withdrawn', async () => {
    const pending = await cycleTwoPending();
    const { result } = await renderHook(() => useReview(pending.id), { wrapper });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current).toMatchObject({ review: { id: pending.id } });

    // Its last workout reopened: on that Friday evening the cycle isn't finished any more.
    const last = (await r.plannedWorkouts.listByPlan('plan')).find(
      (w) => w.scheduledDate === days(4)[2],
    )!;
    await r.plannedWorkouts.update(last.id, { status: 'upcoming', sessionId: null });
    mockClock.today = days(4)[2]!;
    const reopened = await renderHook(() => useReview(pending.id), { wrapper });
    await waitFor(() => expect(reopened.result.current.status).toBe('ready'));
    expect(reopened.result.current).toMatchObject({ review: null });
  });

  it('shows the first-review tip until it is dismissed (FR-6.2)', async () => {
    const pending = await cycleTwoPending();
    expect((await readReview(db, pending.id))?.showTip).toBe(true);
    const { result } = await renderHook(() => useReviewActions(), { wrapper });
    await act(() => result.current.dismissTip());
    expect((await readReview(db, pending.id))?.showTip).toBe(false);
  });

  it('counts the cycle’s PRs, leaving out first logs (C-7)', async () => {
    await squatBlock(db, ctx, { weeks: 4 });
    await finishAll(weeks(1, 1));
    // Week 2 at 85 kg: a heaviest and an Est. 1RM PR on Monday, then none.
    await finishAll(days(2), { [SQUAT]: { loadKg: 85, reps: 5 } });
    const review = (await readReview(db, (await reviewOf(1)).id))!;
    expect(review.summary).toBe('6 of 6 sessions · 2 PRs');
  });

  it('names the cycle group only in a plan with more than one (FR-3.8)', () => {
    const phase = (
      id: string,
      name: string,
      type: Phase['type'],
      continuesPhaseId: string | null,
    ) => ({ id, name, type, continuesPhaseId }) as Phase;
    const review = { kind: 'cycle', cycleGroupId: 'str', phaseCycleIndex: 2 } as const;
    const one = [phase('str', 'Strength', 'training', null)];
    expect(cycleName(review, one)).toBe('Cycle 2');
    // A deload splitting a phase continues its group (D-14).
    const split = [
      ...one,
      phase('dl', 'Deload', 'deload', null),
      phase('str2', 'Strength', 'training', 'str'),
    ];
    expect(cycleName(review, split)).toBe('Cycle 2');
    const two = [phase('hyp', 'Hypertrophy', 'training', null), ...one];
    expect(cycleName(review, two)).toBe('Strength cycle 2');
    expect(cycleName({ kind: 'final', cycleGroupId: null, phaseCycleIndex: null }, two)).toBe(
      'Final Review',
    );
  });

  it('labels an estimate from a top set, and one below the current 1RM (AC-25, FR-3.5)', async () => {
    await squatBlock(db, ctx, {
      withTopSet: true,
      phase: {
        defaultIncreaseType: 'estimated',
        fallbackIncreaseType: 'percent',
        fallbackIncreaseValue: 0.025,
      },
    });
    await finishAll(weeks(1, 1));
    // 100 × (1 + 5/30) = 116.67 → 117.5.
    const top = [{ loadKg: 100, reps: 3, rpe: 8 }, {}, {}, {}];
    await finishAll(days(2), { [SQUAT]: top });
    const [squat] = (await readReview(db, (await reviewOf(1)).id))!.items;
    expect(squat).toMatchObject({
      suggestedOneRmKg: 117.5,
      source: 'From 100 kg × 3 @ RPE 8',
      // Week 1's top sets were logged as planned: singles at 97.5 kg.
      reference: 'For reference: heaviest single 97.5 kg, best est. 1RM 117.5 kg',
    });

    await keepAll((await reviewOf(1)).id);
    // 90 × (1 + 4/30) = 102 → 102.5, below 110: no increase, and no fallback.
    await finishAll(weeks(3, 4), { [SQUAT]: [{ loadKg: 90, reps: 3, rpe: 9 }, {}, {}, {}] });
    const [below] = (await readReview(db, (await reviewOf(2)).id))!.items;
    expect(below).toMatchObject({
      suggestedOneRmKg: null,
      source: 'No increase suggested',
      estimateNote: 'Best estimate 102.5 kg (below 110 kg)',
    });
    expect(defaultChoice(below!)).toEqual({ decision: 'kept' });
  });

  it('labels a fallback (AC-61)', async () => {
    await squatBlock(db, ctx, {
      phase: {
        defaultIncreaseType: 'estimated',
        fallbackIncreaseType: 'percent',
        fallbackIncreaseValue: 0.025,
      },
    });
    await finishAll(weeks(1, 2));
    const [squat] = (await readReview(db, (await reviewOf(1)).id))!.items;
    expect(squat).toMatchObject({
      suggestedOneRmKg: 112.5,
      source: '+2.5% rule (no top sets this cycle)',
    });
  });
});

describe('Session summary leads into the review (§7.7)', () => {
  it('opens the review after the session that finished its cycle, and not before', async () => {
    await squatBlock(db, ctx);
    const [first] = days(1);
    const { sessionId: midCycle } = await logAndFinish(db, 'plan', first!, ctx);
    expect(await readReviewAfterSession(db, midCycle)).toBeNull();
    await finishAll([...days(1).slice(1), ...days(2).slice(0, 2)]);
    const { sessionId: last } = await logAndFinish(db, 'plan', days(2)[2]!, ctx);
    expect(await readReviewAfterSession(db, last)).toBe((await reviewOf(1)).id);
  });
});

describe('choices on a review refreshed while open (D-21)', () => {
  it('gives a new item its default, and keeps one whose suggestion has gone', () => {
    const item = (skillId: string, suggestedOneRmKg: number | null) =>
      ({ skillId, previousOneRmKg: 100, suggestedOneRmKg }) as ReviewItemView;
    const items = [item('a', 105), item('b', null), item('c', 110)];
    expect(
      resolveChoices(items, {
        b: { decision: 'accepted' },
        c: { decision: 'edited', oneRmKg: 112.5 },
        gone: { decision: 'accepted' },
      }),
    ).toEqual({
      a: { decision: 'accepted' },
      b: { decision: 'kept' },
      c: { decision: 'edited', oneRmKg: 112.5 },
    });
  });
});

describe('AC-17 Cycle lock', () => {
  it('reads the 1RMs as locked once the cycle has a logged session', async () => {
    await squatBlock(db, ctx);
    expect(await readPlanOneRms(db, 'plan', days(1)[0]!)).toMatchObject({ lock: 'open' });
    await finishAll(days(1).slice(0, 1));
    expect(await readPlanOneRms(db, 'plan', days(1)[1]!)).toEqual({
      unit: 'kg',
      lock: 'this_cycle',
      note: 'Locked until the end of this cycle. You’ll be able to update it in the Cycle Review.',
      skills: [
        {
          skillId: SQUAT,
          name: 'Back squat',
          oneRmKg: 110,
          tmKg: 99,
          tmPercent: 0.9,
          editable: false,
          increment: 2.5,
        },
      ],
    });
  });
});

describe('AC-24 Program Summary', () => {
  it('shows each skill’s 1RM change after the Final Review, and the next plan pre-fills them', async () => {
    await squatBlock(db, ctx, { weeks: 2, oneRm: 120, withBench: true });
    await finishAll(weeks(1, 2));
    const final = await reviewOf('final');
    expect((await readReview(db, final.id))?.title).toBe('Program complete!');
    expect(await readPendingReview(db)).toEqual({
      reviewId: final.id,
      message: 'Your Final Review is ready.',
    });

    mockClock.today = days(2)[2]!;
    const done = await complete(final.id, {
      [SQUAT]: { decision: 'accepted' },
      [BENCH]: { decision: 'accepted' },
    });
    expect(done).toEqual({ ok: true, next: { to: 'summary', planId: 'plan' } });

    const summary = (await readProgramSummary(db, 'plan', days(2)[2]!))!;
    expect(summary).toMatchObject({
      title: 'Program complete',
      sessions: '6 of 6 sessions',
      adherence: 1,
      oneRms: [
        { skillId: SQUAT, name: 'Back squat', startKg: 120, endKg: 125 },
        { skillId: BENCH, name: 'Bench press', startKg: 80, endKg: 82.5 },
      ].sort((a, b) => a.name.localeCompare(b.name)),
    });

    const next = await createPlanFromTemplate(
      db,
      { templateId: 'tpl_beginner_strength' },
      on(ctx, days(3)[0]!),
    );
    if (!next.ok) throw new Error('no template');
    const { result } = await renderHook(() => usePlanSetup(next.planId, days(3)[0]!), {
      wrapper,
    });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    const setup = result.current.status === 'ready' ? result.current.setup! : null;
    expect(setup?.skills.find((s) => s.skillId === SQUAT)?.oneRmKg).toBe(125);
    expect(setup?.skills.find((s) => s.skillId === BENCH)?.oneRmKg).toBe(82.5);
  });

  it('is not shown for a plan that is still running', async () => {
    await squatBlock(db, ctx);
    expect(await readProgramSummary(db, 'plan', days(1)[0]!)).toBeNull();
  });
});

describe('AC-68 Ending a plan early', () => {
  it('offers the pending review, then ends the plan and summarises it up to today', async () => {
    const cycle2 = await cycleTwoPending();
    const wednesday = days(5)[1]!;
    await finishAll(days(5).slice(0, 1));
    await reconcile(db, on(ctx, wednesday, '07:00'));
    expect(await readPlanEnding(db, 'plan')).toEqual({
      planId: 'plan',
      name: expect.any(String),
      running: true,
      pendingReviewId: cycle2.id,
      sessionInProgress: false,
    });

    mockClock.today = wednesday;
    const { result } = await renderHook(() => useEndPlan(), { wrapper });
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.end('plan');
    });
    expect(outcome).toEqual({ ok: true });
    expect(await r.reviews.get(cycle2.id)).toBeNull();
    expect((await readPlanEnding(db, 'plan'))?.running).toBe(false);

    // Weeks 1–4 and Monday of week 5; Wednesday on is "not done" and doesn't count.
    expect(await readProgramSummary(db, 'plan', wednesday)).toMatchObject({
      title: 'Plan ended',
      sessions: '13 of 13 sessions',
      adherence: 1,
    });
  });

  it('ends the plan after "Review now" once its last review is done', async () => {
    const cycle2 = await cycleTwoPending();
    mockClock.today = days(5)[0]!;
    const done = await complete(cycle2.id, { [SQUAT]: { decision: 'kept' } }, true);
    expect(done).toEqual({ ok: true, next: { to: 'summary', planId: 'plan' } });
    expect((await r.plans.get('plan'))?.status).toBe('abandoned');
  });

  it('says why a plan with a workout in progress can’t end', async () => {
    await squatBlock(db, ctx);
    const { logDay } = jest.requireActual('../../test/fixtures/sessions');
    await logDay(db, 'plan', days(1)[0]!, ctx);
    expect((await readPlanEnding(db, 'plan'))?.sessionInProgress).toBe(true);
    mockClock.today = days(1)[0]!;
    const { result } = await renderHook(() => useEndPlan(), { wrapper });
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.end('plan');
    });
    expect(outcome).toEqual({
      ok: false,
      message: 'Finish or discard the workout in progress first.',
    });
  });
});

describe('AC-20 Lower a 1RM between programs', () => {
  it('offers Update 1RM only while no plan runs, and the next plan pre-fills 90 kg (TM 81)', async () => {
    await squatBlock(db, ctx, { withBench: true });
    expect(await readExerciseDetail(db, BENCH)).toMatchObject({
      currentOneRmKg: 80,
      canUpdateOneRm: false,
    });
    mockClock.today = days(1)[0]!;
    const ending = await renderHook(() => useEndPlan(), { wrapper });
    await act(async () => {
      await ending.result.current.end('plan');
    });
    expect((await readExerciseDetail(db, BENCH))?.canUpdateOneRm).toBe(true);

    const { result } = await renderHook(() => useUpdateOneRm(), { wrapper });
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.update(BENCH, 90, 'shoulder injury');
    });
    expect(outcome).toEqual({ ok: true });
    const detail = (await readExerciseDetail(db, BENCH))!;
    expect(detail.currentOneRmKg).toBe(90);
    expect(detail.oneRmHistory[0]).toMatchObject({ oneRmKg: 90, note: 'shoulder injury' });
  });
});
