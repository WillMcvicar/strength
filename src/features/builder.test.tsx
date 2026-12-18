// The Plan builder, workout editor and Plan Detail view-models (DESIGN §7.9, §7.10; FR-2.4–2.7,
// FR-2.11, FR-2.15, FR-3.3b, FR-3.5, C-5, D-48), read from a real migrated database.
import { renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import type { Db } from '@/data/db';
import { liveDb, type LiveDb } from '@/data/live';
import { repositories } from '@/data/repositories';
import { ruleText, usePlanBuilder, type BuilderView } from '@/features/builder';
import { DatabaseProvider } from '@/features/database';
import { usePlanOneRms } from '@/features/oneRms';
import { usePlanDetail, type PlanDetailView } from '@/features/planDetail';
import { setText, useWorkoutEditor, type WorkoutEditorView } from '@/features/workoutEditor';
import type { ServiceContext } from '@/services/context';
import { editBlueprint, type BlueprintEdit } from '@/services/editBlueprint';
import { insertDeload } from '@/services/insertDeload';

import { openMigratedTestDb } from '../../test/db/betterSqlite3';
import { idSequence } from '../../test/fixtures/ids';
import { aPlan, FULL_BODY_AB, sets, topSet } from '../../test/fixtures/plans';
import { aStartedPlan, logAndFinish, logDay, MON, on } from '../../test/fixtures/sessions';

let db: Db;
let live: LiveDb;
let ctx: ServiceContext;
const wrapper = ({ children }: { children: ReactNode }) => (
  <DatabaseProvider value={live}>{children}</DatabaseProvider>
);

beforeEach(async () => {
  db = await openMigratedTestDb();
  live = liveDb(db);
  ctx = { today: '2026-09-12', now: '2026-09-12T09:00:00.000Z', newId: idSequence() };
});

afterEach(async () => {
  await db.closeAsync();
});

const builder = async (planId = 'plan') => {
  const { result } = await renderHook(() => usePlanBuilder(planId), { wrapper });
  await waitFor(() => expect(result.current.status).toBe('ready'));
  return (result.current as { builder: BuilderView | null }).builder!;
};

const editor = async (workoutId: string, planId = 'plan') => {
  const { result } = await renderHook(() => useWorkoutEditor(planId, workoutId), { wrapper });
  await waitFor(() => expect(result.current.status).toBe('ready'));
  return (result.current as { workout: WorkoutEditorView | null }).workout;
};

const edit = (change: BlueprintEdit, at = ctx) =>
  editBlueprint(db, { planId: 'plan', edit: change }, at);

const draft = () =>
  aPlan()
    .withWorkouts('Full body A', 'Full body B', 'Arms')
    .withExercises('Full body A', [
      { skill: 'skill_back_squat', sets: [topSet(), ...sets(3, { loadPercent: 0.8 })] },
      {
        skill: 'skill_dumbbell_curl',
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
    .withOneRm('skill_back_squat', 100)
    .build(db);

describe('the builder view (§7.10)', () => {
  it('lists the phase, its workouts with where they are used, and each cycle week’s days', async () => {
    await draft();
    const view = await builder();
    expect(view).toMatchObject({
      draft: true,
      rulesOpen: true,
      tmPercent: 0.9,
      totalWeeks: 12,
      issues: [
        { message: 'Arms has no exercises.', blocking: true },
        { message: 'Arms isn’t on any day. Put it on a day or delete it.', blocking: true },
      ],
    });
    const [phase] = view.phases;
    expect(phase).toMatchObject({
      name: 'Block 1',
      summary: '12 wk · 2-wk cycle',
      parts: [],
      ruleText: '+2.5 kg each cycle',
      cycleNote: { text: '12 training weeks = 6 cycles', partial: false },
    });
    expect(phase!.workouts.map((w) => [w.name, w.exercises, w.usedOn])).toEqual([
      ['Full body A', '2 exercises', 'Mon and Fri in week A, Wed in week B'],
      ['Full body B', '1 exercise', 'Wed in week A, Mon and Fri in week B'],
      ['Arms', '0 exercises', 'Not on any day'],
    ]);
    expect(
      phase!.cycleWeeks.map((w) => [w.label, w.slots.map((s) => `${s.day} ${s.workoutName}`)]),
    ).toEqual([
      ['Week A', ['Mon Full body A', 'Wed Full body B', 'Fri Full body A']],
      ['Week B', ['Mon Full body B', 'Wed Full body A', 'Fri Full body B']],
    ]);
    // Squat and bench are %-based; the curl isn't, so it has no rule of its own.
    expect(phase!.lifts.map((l) => [l.name, l.text])).toEqual([
      ['Back squat', 'Same as phase'],
      ['Bench press', 'Same as phase'],
    ]);
  });

  it('AC-57 Continuation display: shows a phase split by a deload as one phase with its parts', async () => {
    await draft();
    await insertDeload(db, { planId: 'plan', afterWeek: 6 }, ctx);
    const view = await builder();
    expect(view.totalWeeks).toBe(13);
    expect(view.rows).toHaveLength(1);
    expect(view.phases[0]!.parts).toEqual([
      { kind: 'training', weeks: 'weeks 1–6', cycles: 'cycles 1–3' },
      { kind: 'deload', id: 'id-1', weeks: 'week 7' },
      { kind: 'training', weeks: 'weeks 8–13', cycles: 'cycles 4–6' },
    ]);
    expect(view.deloads).toEqual([
      expect.objectContaining({
        id: 'id-1',
        weeks: 'week 7',
        lengthWeeks: 1,
        volumeFactor: 0.5,
        loadFactor: 0.9,
        rpeCap: 7,
        inside: true,
      }),
    ]);
  });

  it('lists a deload after the phase on its own row', async () => {
    await draft();
    await insertDeload(db, { planId: 'plan', afterWeek: 12, lengthWeeks: 2 }, ctx);
    const view = await builder();
    expect(view.rows.map((r) => r.kind)).toEqual(['training', 'deload']);
    expect(view.deloads[0]).toMatchObject({ weeks: 'weeks 13–14', inside: false });
  });

  it('words each lift’s rule and the estimated rule’s fallback note (FR-3.5)', async () => {
    await draft();
    await edit({
      kind: 'phase',
      phaseId: 'plan:block1',
      rule: {
        type: 'estimated',
        value: null,
        valueLb: null,
        fallbackType: 'percent',
        fallbackValue: 0.025,
        fallbackValueLb: null,
      },
    });
    await edit({
      kind: 'lift_rule',
      phaseId: 'plan:block1',
      skillId: 'skill_bench_press',
      rule: {
        type: 'fixed',
        value: 2.5,
        valueLb: null,
        fallbackType: null,
        fallbackValue: null,
        fallbackValueLb: null,
      },
    });
    const phase = (await builder()).phases[0]!;
    expect(phase.ruleText).toBe('Estimated from your top sets, or +2.5% without one');
    expect(phase.lifts.map((l) => [l.name, l.text])).toEqual([
      ['Back squat', 'Same as phase'],
      ['Bench press', '+2.5 kg each cycle'],
    ]);
    // Bench has its own fixed rule, and squat has a top set, so no lift is fallback-only.
    expect(phase.notes).toEqual([]);
    await edit({
      kind: 'lift_rule',
      phaseId: 'plan:block1',
      skillId: 'skill_bench_press',
      rule: null,
    });
    expect((await builder()).phases[0]!.notes).toEqual([
      'Bench press has no top set, so its increases will always use the fallback rule.',
    ]);
  });

  it('flags an empty cycle week as a planned rest week to confirm, not a blocker', async () => {
    await aPlan()
      .withWorkouts('Full body A')
      .withExercises('Full body A', [{ skill: 'skill_bench_press', sets: sets(3) }])
      .withSchedule({ A: { Mon: 'Full body A' } })
      .build(db);
    expect((await builder()).issues).toEqual([
      { message: 'Week B of Block 1 has no workouts.', blocking: false },
    ]);
  });

  it('keeps a deleted workout that history refers to, without Delete (C-5, D-48)', async () => {
    const plan = await aStartedPlan(db, ctx);
    await logAndFinish(db, plan.planId, MON, ctx);
    const a = plan.workoutIds['Full body A']!;
    await edit({ kind: 'delete_workout', workoutId: a }, on(ctx, '2026-09-15'));
    const view = await builder();
    expect(view).toMatchObject({ draft: false, rulesOpen: false, issues: [] });
    expect(view.phases[0]!.workouts.find((w) => w.id === a)).toMatchObject({
      usedOn: 'Not on any day',
      deletable: false,
    });
  });

  it('is null for a plan that has gone', async () => {
    expect(await builder('nope')).toBeNull();
  });

  it.each([
    [{ type: 'none' }, 'kg', 'No increase suggested'],
    [{ type: 'fixed', value: null, valueLb: 5 }, 'kg', '+2.27 kg each cycle'],
    [{ type: 'fixed', value: 2.5, valueLb: null }, 'lb', '+5.51 lb each cycle'],
    [{ type: 'fixed', value: 2.5, valueLb: 5 }, 'lb', '+5 lb each cycle'],
    [
      { type: 'estimated', fallbackType: 'fixed', fallbackValue: 5 },
      'kg',
      'Estimated from your top sets, or +5 kg without one',
    ],
    [{ type: 'estimated', fallbackType: 'none' }, 'kg', 'Estimated from your top sets'],
  ] as const)('words the rule %j for a %s user', (rule, unit, text) => {
    const blank = {
      value: null,
      valueLb: null,
      fallbackType: null,
      fallbackValue: null,
      fallbackValueLb: null,
    };
    expect(ruleText({ ...blank, ...rule }, unit)).toBe(text);
  });
});

describe('the workout editor view (§7.10)', () => {
  it('words each set and summarises each exercise', async () => {
    const built = await draft();
    const view = (await editor(built.workoutIds['Full body A']!))!;
    expect(view).toMatchObject({
      name: 'Full body A',
      usedOn: 'Mon and Fri in week A, Wed in week B',
      deletable: true,
      isDeload: false,
    });
    const [squat, curl] = view.exercises;
    expect(squat).toMatchObject({
      name: 'Back squat',
      summary: '4 sets',
      canAddTopSet: false,
      first: true,
      last: false,
      loadTypes: ['percent_tm', 'top_set', 'double_progression', 'fixed'],
    });
    expect(squat!.rows).toEqual([
      { label: 'Top set', text: '1–3 reps · 97.5% TM · RPE 8' },
      { label: 'Set 1', text: '5 reps · 80% TM · RPE 7–8' },
      { label: 'Set 2', text: '5 reps · 80% TM · RPE 7–8' },
      { label: 'Set 3', text: '5 reps · 80% TM · RPE 7–8' },
    ]);
    expect(curl).toMatchObject({
      summary: '3 × 8–12 reps · double progression',
      same: true,
      canAddTopSet: false,
      loadTypes: ['double_progression', 'fixed'],
      increment: 2,
      last: true,
    });
  });

  it('names superset partners after linking', async () => {
    const built = await draft();
    const [squat, curl] = built.exerciseIds['Full body A']!;
    await edit({ kind: 'link_superset', exerciseIds: [squat!, curl!] });
    const view = (await editor(built.workoutIds['Full body A']!))!;
    expect(view.exercises.map((e) => e.supersetText)).toEqual([
      'Superset with Dumbbell curl',
      'Superset with Back squat',
    ]);
  });

  it.each([
    [
      { loadType: 'fixed', loadPercent: null, fixedLoadKg: 60 },
      'weight_reps',
      '5 reps · 60 kg · RPE 7–8',
    ],
    [
      {
        loadType: 'fixed',
        loadPercent: null,
        fixedLoadKg: -10,
        targetRpeMax: null,
        targetRpeMin: null,
      },
      'bodyweight_plus_load',
      '5 reps · BW -10 kg',
    ],
    [
      { loadType: 'fixed', loadPercent: null, fixedLoadKg: 10, targetRpeMin: null },
      'bodyweight_plus_load',
      '5 reps · BW +10 kg · RPE 8',
    ],
    [
      {
        loadType: 'bodyweight',
        loadPercent: null,
        repsMin: 1,
        repsMax: 1,
        isAmrap: true,
        targetRpeMax: null,
        targetRpeMin: null,
      },
      'bodyweight_plus_load',
      '1+ reps · bodyweight',
    ],
    [
      {
        loadType: 'bodyweight',
        loadPercent: null,
        repsMin: 1,
        repsMax: 1,
        targetRpeMax: null,
        targetRpeMin: null,
      },
      'reps_only',
      '1 rep',
    ],
    [
      {
        loadType: 'bodyweight',
        loadPercent: null,
        repsMin: null,
        repsMax: null,
        targetTimeSec: 30,
        targetRpeMax: null,
        targetRpeMin: null,
      },
      'time',
      '30 s',
    ],
    [
      {
        loadType: 'bodyweight',
        loadPercent: null,
        repsMin: null,
        repsMax: null,
        targetRpeMax: null,
        targetRpeMin: null,
      },
      'completion_only',
      'done',
    ],
  ] as const)('words the set %j of a %s skill', (over, trackingType, text) => {
    const base = {
      isWarmup: false,
      repsMin: 5,
      repsMax: 5,
      isAmrap: false,
      targetRpeMin: 7,
      targetRpeMax: 8,
      loadType: 'percent_tm' as const,
      loadPercent: 0.75,
      fixedLoadKg: null,
      targetTimeSec: null,
    };
    expect(setText({ ...base, ...over }, trackingType, 'kg')).toBe(text);
  });

  it('is null for a workout of another plan', async () => {
    await draft();
    expect(await editor('nope')).toBeNull();
  });
});

describe('Plan Detail (§7.9)', () => {
  it('shows each phase with its weeks, cycle and review, and where Push back starts', async () => {
    const built = await draft();
    await insertDeload(db, { planId: 'plan', afterWeek: 6 }, ctx);
    const { result } = await renderHook(() => usePlanDetail('plan', '2026-09-12'), { wrapper });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current).toMatchObject({
      plan: {
        statusLabel: 'Draft',
        progress: null,
        running: false,
        shiftFromWorkoutId: null,
        phases: [
          { name: 'Block 1', summary: 'Weeks 1–6 · 2-week cycle · Review every cycle' },
          { type: 'deload', summary: 'Week 7 · Deload' },
          { name: 'Block 1', summary: 'Weeks 8–13 · 2-week cycle · Review every cycle' },
        ],
      },
    });
    expect(built.planId).toBe('plan');
  });

  it('starts Push back at the first workout still to do, a missed one included', async () => {
    const plan = await aStartedPlan(db, ctx);
    await logAndFinish(db, plan.planId, MON, ctx);
    const { result } = await renderHook(() => usePlanDetail(plan.planId, '2026-09-17'), {
      wrapper,
    });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    const view = (result.current as { plan: PlanDetailView }).plan;
    expect(view).toMatchObject({ statusLabel: 'Active', running: true });
    // Wednesday was missed, so the rest of the plan moves from it.
    const workouts = await repositories(db).plannedWorkouts.listByPlan(plan.planId);
    expect(workouts.find((w) => w.id === view.shiftFromWorkoutId)?.scheduledDate).toBe(
      '2026-09-16',
    );
  });
});

describe('FR-3.3b the plan’s 1RMs', () => {
  const oneRms = async (planId: string, today: string) => {
    const { result } = await renderHook(() => usePlanOneRms(planId, today), { wrapper });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    return (
      result.current as { oneRms: NonNullable<unknown> & { skills: unknown[]; note: string } }
    ).oneRms;
  };

  it('are editable until the first workout is logged, then only a lift with no 1RM is', async () => {
    const plan = await aStartedPlan(db, ctx);
    expect(await oneRms(plan.planId, '2026-09-13')).toMatchObject({
      note: 'You can change these until you log your first workout, then at each Cycle Review.',
      skills: [
        { name: 'Back squat', oneRmKg: 125, tmKg: 112.5, editable: true },
        { name: 'Bench press', oneRmKg: 100, editable: true },
      ],
    });
    await logDay(db, plan.planId, MON, ctx);
    await edit(
      {
        kind: 'add_exercise',
        workoutId: plan.workoutIds['Full body A']!,
        skillId: 'skill_deadlift',
      },
      on(ctx, MON),
    );
    expect((await oneRms(plan.planId, MON)).skills).toEqual([
      expect.objectContaining({ name: 'Back squat', editable: false }),
      expect.objectContaining({ name: 'Bench press', editable: false }),
      expect.objectContaining({ name: 'Deadlift', oneRmKg: null, tmKg: null, editable: true }),
    ]);
  });
});
