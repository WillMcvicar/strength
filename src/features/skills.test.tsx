// The Skill Library view-models (FR-1.3–1.6, FR-1.10, DESIGN §7.13, D-16, D-49), read from a
// real migrated database.
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import type { SkillDraft } from '@/core/skills';
import type { Db } from '@/data/db';
import { liveDb, type LiveDb } from '@/data/live';
import { repositories } from '@/data/repositories';
import { DatabaseProvider } from '@/features/database';
import { useSkillActions, useSkillEditor, type SkillEditorView } from '@/features/skillEditor';
import { useSkillLibrary, type SkillFilter, type SkillRowView } from '@/features/skillLibrary';
import { useSkillSearch } from '@/features/skillSearch';
import { addExercise } from '@/services/addExercise';
import { completeSet } from '@/services/completeSet';
import type { ServiceContext } from '@/services/context';
import { createPlan } from '@/services/createPlan';
import { createSkill } from '@/services/createSkill';
import { editBlueprint } from '@/services/editBlueprint';
import { startAdHocSession } from '@/services/startAdHocSession';

import { openMigratedTestDb } from '../../test/db/betterSqlite3';
import { idSequence } from '../../test/fixtures/ids';

jest.mock('@/features/serviceContext', () => {
  const { idSequence: ids } = jest.requireActual('../../test/fixtures/ids');
  const newId = ids('action');
  return {
    serviceContext: () => ({ today: '2026-09-14', now: '2026-09-14T10:00:00.000Z', newId }),
  };
});

let db: Db;
let live: LiveDb;
let ctx: ServiceContext;
const wrapper = ({ children }: { children: ReactNode }) => (
  <DatabaseProvider value={live}>{children}</DatabaseProvider>
);

beforeEach(async () => {
  db = await openMigratedTestDb();
  live = liveDb(db);
  ctx = { today: '2026-09-14', now: '2026-09-14T09:00:00.000Z', newId: idSequence() };
});

afterEach(async () => {
  await db.closeAsync();
});

const ZERCHER: SkillDraft = {
  name: 'Zercher squat',
  muscleGroup: 'quads',
  secondaryMuscles: ['glutes', 'abs'],
  equipment: 'barbell',
  trackingType: 'weight_reps',
  loadConvention: 'total',
  isUnilateral: false,
  isMainLift: false,
  loadIncrementKg: null,
  loadIncrementLb: null,
};

async function zercher(): Promise<string> {
  const result = await createSkill(db, ZERCHER, ctx);
  if (!result.ok) throw new Error(result.reason);
  return result.skillId;
}

const library = async (filter: Partial<SkillFilter>) => {
  const { result } = await renderHook(
    () => useSkillLibrary({ query: '', muscle: null, equipment: null, ...filter }),
    { wrapper },
  );
  await waitFor(() => expect(result.current.status).toBe('ready'));
  return (result.current as { skills: SkillRowView[] }).skills;
};

const editor = async (skillId: string) => {
  const { result } = await renderHook(() => useSkillEditor(skillId), { wrapper });
  await waitFor(() => expect(result.current.status).toBe('ready'));
  return (result.current as { editor: SkillEditorView | null }).editor;
};

describe('FR-1.4 the Skill Library list', () => {
  it('describes each skill, and finds a custom one by a secondary muscle (D-49)', async () => {
    const id = await zercher();
    await repositories(db).skills.update(id, { isArchived: true });

    expect(await library({ query: 'zercher', muscle: 'abs' })).toEqual([]);
    expect(await library({ query: 'zercher', muscle: 'abs', showArchived: true })).toEqual([
      {
        id,
        name: 'Zercher squat',
        detail: 'Quads · Barbell',
        custom: true,
        archived: true,
        spoken: 'Zercher squat, Quads, Barbell, Custom, Archived',
      },
    ]);
  });

  it('FR-1.5: the picker never offers an archived skill', async () => {
    await repositories(db).skills.update('skill_plank', { isArchived: true });
    const { result } = await renderHook(() => useSkillSearch('plank'), { wrapper });
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current).toEqual([]);

    const filtered = await renderHook(
      () => useSkillSearch('', { muscle: 'quads', equipment: 'machine' }),
      { wrapper },
    );
    await waitFor(() => expect(filtered.result.current).not.toBeNull());
    expect(filtered.result.current!.map((s) => s.name)).toEqual(['Leg extension', 'Leg press']);
  });

  it('keeps the last rows on screen while a new search is read', async () => {
    const seen: string[] = [];
    const { result, rerender } = await renderHook(
      ({ query }: { query: string }) => {
        const view = useSkillLibrary({ query, muscle: null, equipment: null });
        seen.push(view.status === 'ready' ? view.skills.map((s) => s.name).join() : view.status);
        return view;
      },
      { wrapper, initialProps: { query: 'front squat' } },
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));
    seen.length = 0;

    await rerender({ query: 'back squat' });
    await waitFor(() => expect(seen.at(-1)).toBe('Back squat'));
    // The old rows until the new ones arrive, never a blank list.
    expect(seen).not.toContain('loading');
    expect(seen[0]).toBe('Front squat');
  });
});

describe('AC-60 Skill locks after logging', () => {
  it('shows tracking type and load convention locked, with the reason', async () => {
    const id = await zercher();
    const started = await startAdHocSession(db, {}, ctx);
    if (!started.ok) throw new Error(started.reason);
    await addExercise(db, { sessionId: started.sessionId, skillId: id }, ctx);
    const [exercise] = await repositories(db).sessions.exercises(started.sessionId);
    await completeSet(db, { setLogId: exercise!.sets[0]!.id, reps: 5, loadKg: 60 }, ctx);

    expect(await editor(id)).toMatchObject({
      skillId: id,
      draft: ZERCHER,
      custom: true,
      archived: false,
      locked: { trackingType: 'logged', loadConvention: 'logged' },
      trackingNote: 'Can’t change after logging. Past workouts keep how they were logged.',
      builtInNote: null,
      logged: true,
      unit: 'kg',
      defaultIncrement: { kg: 2.5, lb: 5 },
    });
  });
});

describe('D-49 the skill editor', () => {
  it('names the plans that hold a custom skill’s tracking fields', async () => {
    const id = await zercher();
    for (const name of ['My plan', 'Strength block']) {
      const { planId } = await createPlan(db, { name }, ctx);
      const [phase] = await repositories(db).blueprints.phasesOfPlan(planId);
      const added = await editBlueprint(
        db,
        { planId, edit: { kind: 'add_workout', phaseId: phase!.id, name: 'Legs' } },
        ctx,
      );
      await editBlueprint(
        db,
        {
          planId,
          edit: { kind: 'add_exercise', workoutId: added.ok ? added.createdId! : '', skillId: id },
        },
        ctx,
      );
    }
    expect(await editor(id)).toMatchObject({
      locked: { trackingType: 'in_plan', loadConvention: 'in_plan' },
      trackingNote:
        'Can’t change while My plan and Strength block use it. Take it out of the plan’s workouts first.',
      logged: false,
    });

    // Every new plan starts as "My plan", so two of one name are counted, not repeated.
    const { planId } = await createPlan(db, { name: 'My plan' }, ctx);
    const [phase] = await repositories(db).blueprints.phasesOfPlan(planId);
    const added = await editBlueprint(
      db,
      { planId, edit: { kind: 'add_workout', phaseId: phase!.id, name: 'Legs' } },
      ctx,
    );
    await editBlueprint(
      db,
      {
        planId,
        edit: { kind: 'add_exercise', workoutId: added.ok ? added.createdId! : '', skillId: id },
      },
      ctx,
    );
    expect((await editor(id))!.trackingNote).toBe(
      'Can’t change while 2 plans named My plan and Strength block use it. Take it out of the plan’s workouts first.',
    );
  });

  it('leaves only the increments open on a built-in skill', async () => {
    const view = await editor('skill_back_squat');
    expect(view).toMatchObject({
      custom: false,
      trackingNote: null,
      builtInNote: 'A built-in exercise. You can change its load increments, or archive it.',
    });
    expect(view!.locked.loadIncrementKg).toBeUndefined();
    expect(view!.locked.name).toBe('built_in');
  });

  it('reads a missing skill as null', async () => {
    expect(await editor('nope')).toBeNull();
  });

  it('words a taken name with the name of the exercise already there', async () => {
    const { result } = await renderHook(() => useSkillActions(), { wrapper });
    let outcome: Awaited<ReturnType<typeof result.current.create>> | undefined;
    await act(async () => {
      outcome = await result.current.create({ ...ZERCHER, name: ' back  SQUAT ' });
    });
    expect(outcome).toEqual({ ok: false, message: 'You already have Back squat.' });

    // A "$" in a name is shown as typed, never read as a replacement pattern.
    await createSkill(db, { ...ZERCHER, name: 'Cable $$ row $&' }, ctx);
    await act(async () => {
      outcome = await result.current.create({ ...ZERCHER, name: 'cable $$ ROW $&' });
    });
    expect(outcome).toEqual({ ok: false, message: 'You already have Cable $$ row $&.' });

    await act(async () => {
      outcome = await result.current.create(ZERCHER);
    });
    expect(outcome).toMatchObject({ ok: true });
    const skillId = (outcome as { skillId: string }).skillId;

    let saved: Awaited<ReturnType<typeof result.current.save>> | undefined;
    await act(async () => {
      saved = await result.current.save(skillId, { loadIncrementKg: 0 });
    });
    expect(saved).toEqual({
      ok: false,
      message: 'An increment must be more than 0, and at most 25 kg or 50 lb.',
    });
    await act(async () => {
      saved = await result.current.archive(skillId, true);
    });
    expect(saved).toEqual({ ok: true });
    await act(async () => {
      saved = await result.current.archive('nope', true);
    });
    expect(saved).toEqual({ ok: false, message: 'This exercise isn’t available.' });
  });
});
