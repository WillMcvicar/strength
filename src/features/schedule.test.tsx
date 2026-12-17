// Schedule changes in the view-model (FR-4.5–4.7, FR-4.12, FR-4.13, D-4, C-3; DESIGN §7.9): the
// shift and move previews, the actions and the schedule history with Undo, read from a real
// migrated database. Beginner-style Mon/Wed/Fri from Monday 14 September 2026, 12 weeks:
// week 1 is Full body A, B, A and week 2 is B, A, B (test/fixtures/sessions.ts).
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import type { PlannedWorkout } from '@/core';
import type { Db } from '@/data/db';
import { liveDb, type LiveDb } from '@/data/live';
import { repositories } from '@/data/repositories';
import { DatabaseProvider } from '@/features/database';
import {
  previewMove,
  previewShift,
  useScheduleActions,
  useScheduleHistory,
  useScheduleScope,
  type ScheduleScopeView,
} from '@/features/schedule';
import { useWeek } from '@/features/week';

import { openMigratedTestDb } from '../../test/db/betterSqlite3';
import { idSequence } from '../../test/fixtures/ids';
import { aStartedPlan, FRI, START, WED } from '../../test/fixtures/sessions';

jest.mock('@/features/serviceContext', () => {
  const { idSequence: ids } = jest.requireActual('../../test/fixtures/ids');
  const newId = ids('ui');
  return {
    serviceContext: () => ({ today: '2026-09-14', now: '2026-09-14T07:30:00.000Z', newId }),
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
let planId: string;
const wrapper = ({ children }: { children: ReactNode }) => (
  <DatabaseProvider value={live}>{children}</DatabaseProvider>
);

beforeEach(async () => {
  db = await openMigratedTestDb();
  live = liveDb(db);
  const ctx = { today: START, now: `${START}T07:00:00.000Z`, newId: idSequence('plan') };
  ({ planId } = await aStartedPlan(db, ctx));
});

afterEach(async () => {
  await db.closeAsync();
});

const workoutOn = async (date: string): Promise<PlannedWorkout> => {
  const all = await repositories(db).plannedWorkouts.listByPlan(planId);
  const found = all.filter((w) => w.scheduledDate === date);
  if (found.length !== 1) throw new Error(`${found.length} workouts on ${date}`);
  return found[0]!;
};

async function scopeOf(plannedWorkoutId: string, today = START): Promise<ScheduleScopeView> {
  const { result } = await renderHook(() => useScheduleScope(plannedWorkoutId, today), {
    wrapper,
  });
  await waitFor(() => expect(result.current.status).toBe('ready'));
  const scope = result.current.status === 'ready' ? result.current.scope : null;
  if (!scope) throw new Error('no scope');
  return scope;
}

async function actions() {
  const { result } = await renderHook(() => useScheduleActions(), { wrapper });
  return result;
}

describe('AC-48 Move one onto a busy day', () => {
  it('warns "You’ll have 2 workouts on Fri", then Friday shows both workouts in the week view', async () => {
    const wednesday = await workoutOn(WED);
    const scope = await scopeOf(wednesday.id);
    expect(scope).toMatchObject({ name: 'Full body B', date: WED, today: START });

    // The SRS writes "You'll"; the app's copy uses the typographic apostrophe throughout (§6.6).
    expect(previewMove(scope, FRI)).toEqual({ ok: true, warning: 'You’ll have 2 workouts on Fri' });
    expect(previewMove(scope, '2026-09-17')).toEqual({ ok: true, warning: null });

    const schedule = await actions();
    let outcome: unknown;
    await act(async () => {
      outcome = await schedule.current.move(wednesday.id, FRI);
    });
    expect(outcome).toEqual({ ok: true, sharesDayWith: [expect.any(String)] });

    const { result } = await renderHook(() => useWeek(0, START), { wrapper });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    const week = result.current.status === 'ready' ? result.current.week : null;
    expect(week?.days.map((d) => [d.date, d.workouts.map((w) => w.name)])).toEqual([
      ['2026-09-14', ['Full body A']],
      ['2026-09-15', []],
      ['2026-09-16', []],
      ['2026-09-17', []],
      ['2026-09-18', ['Full body A', 'Full body B']],
      ['2026-09-19', []],
      ['2026-09-20', []],
    ]);
  });

  it('rejects a move to yesterday, in the preview and in the action', async () => {
    const friday = await workoutOn(FRI);
    // On Wednesday, Tuesday is yesterday.
    const scope = await scopeOf(friday.id, WED);
    expect(previewMove(scope, '2026-09-15')).toEqual({
      ok: false,
      message: 'Pick today or a later day.',
    });

    const schedule = await actions();
    let outcome: unknown;
    await act(async () => {
      outcome = await schedule.current.move(friday.id, '2026-09-13');
    });
    expect(outcome).toEqual({ ok: false, message: 'Pick today or a later day.' });
    expect((await workoutOn(FRI)).id).toBe(friday.id);
  });
});

describe('Shift preview (FR-4.5, FR-4.6, §7.9)', () => {
  it('previews every changed date and the new end date', async () => {
    const friday = await workoutOn(FRI);
    const preview = previewShift(await scopeOf(friday.id), 1);
    expect(preview).toMatchObject({
      ok: true,
      changes: expect.arrayContaining([{ id: friday.id, from: FRI, to: '2026-09-19' }]),
      // 12 weeks from Monday 14 September end on Friday 4 December; one day later is the 5th.
      endDate: '2026-12-05',
    });
  });

  it('names the workout in the way, and says it is skipped (AC-47)', async () => {
    const monday = await workoutOn(START);
    const wednesday = await workoutOn(WED);
    const schedule = await actions();
    await act(async () => {
      await schedule.current.skip(wednesday.id);
    });

    expect(previewShift(await scopeOf(monday.id), 2)).toEqual({
      ok: false,
      message:
        'That would put two workouts on Wed 16 Sep: Full body B (skipped) is there already. To share a day, use Move this one only.',
    });
  });

  it('says why a pull forward can’t go before today', async () => {
    const wednesday = await workoutOn(WED);
    expect(previewShift(await scopeOf(wednesday.id), -3)).toEqual({
      ok: false,
      message: 'That would move a workout to before today.',
    });
  });
});

describe('Schedule history (FR-4.13, C-3)', () => {
  async function history() {
    const { result } = await renderHook(() => useScheduleHistory(planId), { wrapper });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    return result;
  }
  const rows = (result: Awaited<ReturnType<typeof history>>) =>
    result.current.status === 'ready' ? result.current.rows : [];

  it('lists changes newest first; only the latest one not undone offers Undo', async () => {
    const wednesday = await workoutOn(WED);
    const nextMonday = await workoutOn('2026-09-21');
    const schedule = await actions();
    await act(async () => {
      await schedule.current.shift(wednesday.id, 1);
    });
    // Next Monday's Full body B is now on Tuesday 22nd; Wednesday 23rd is free.
    await act(async () => {
      await schedule.current.move(nextMonday.id, '2026-09-23');
    });

    const result = await history();
    expect(rows(result)).toMatchObject([
      {
        summary: 'Moved Full body B from Tue 22 Sep to Wed 23 Sep',
        createdAt: '2026-09-14T07:30:00.000Z',
        undone: false,
        undo: { available: true },
      },
      { summary: 'Pushed back 1 day from Wed 16 Sep', undone: false, undo: null },
    ]);

    // Undo the move: it stays in the history as undone, and the shift becomes the latest.
    const [move] = rows(result);
    let outcome: unknown;
    await act(async () => {
      outcome = await schedule.current.undo(move!.id);
    });
    expect(outcome).toEqual({ ok: true });
    await waitFor(() => expect(rows(result)[0]).toMatchObject({ undone: true, undo: null }));
    expect(rows(result)[1]).toMatchObject({ undo: { available: true } });
    expect((await workoutOn('2026-09-22')).id).toBe(nextMonday.id);
  });

  it('says why the latest change can’t be undone once a workout it moved is skipped', async () => {
    const wednesday = await workoutOn(WED);
    const schedule = await actions();
    await act(async () => {
      await schedule.current.shift(wednesday.id, 1);
    });
    await act(async () => {
      await schedule.current.skip(wednesday.id);
    });

    const result = await history();
    expect(rows(result)).toEqual([
      expect.objectContaining({
        undo: {
          available: false,
          why: 'A workout it moved has been done or skipped since, so it can’t be undone.',
        },
      }),
    ]);

    let outcome: unknown;
    await act(async () => {
      outcome = await schedule.current.undo(rows(result)[0]!.id);
    });
    expect(outcome).toEqual({
      ok: false,
      message: 'A workout it moved has been done or skipped since, so it can’t be undone.',
    });
  });
});
