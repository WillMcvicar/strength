// Schedule changes (FR-4.5–4.7, FR-4.12, FR-4.13, FR-7.6; DESIGN §3.8, §7.2, §7.3, §7.9): the
// actions Today, Workout detail and the plan overview offer, their previews, and the schedule
// history with Undo. Validation is core's (`planShift`, `planMove`, `canUndo`); this turns it into
// plain words (§6.6) and reschedules the workout reminder after a change (§2.6).
import { useCallback, useState } from 'react';

import {
  canUndo,
  planMove,
  planShift,
  shortDay,
  type DateChange,
  type LocalDate,
  type PlannedWorkout,
  type ShiftResult,
} from '@/core';
import type { Db } from '@/data/db';
import { repositories } from '@/data/repositories';
import { today as clockToday } from '@/services/clock';
import type { ServiceResult } from '@/services/context';
import { doMissedNow, type DoMissedNowError } from '@/services/doMissedNow';
import { moveWorkout, type MoveWorkoutError } from '@/services/moveWorkout';
import { shiftSchedule, type ShiftScheduleError } from '@/services/shiftSchedule';
import { skipWorkout, type SkipWorkoutError } from '@/services/skipWorkout';
import { undoScheduleChange, type UndoScheduleChangeError } from '@/services/undoScheduleChange';

import { useDb } from './database';
import { workoutNames } from './plannedWorkout';
import { syncWorkoutReminder } from './reminder';
import { serviceContext } from './serviceContext';
import { START_MESSAGES } from './today';
import { useLiveQuery } from './useLiveQuery';

type Loaded<T> = { status: 'loading' } | { status: 'failed'; error: Error } | T;

// ── Messages (§6.6) ──────────────────────────────────────────────────────────────────────────

const COMMON = {
  not_found: 'This workout is no longer in your plan.',
  plan_not_active: 'This plan isn’t running.',
  session_in_progress: 'Finish or discard the workout in progress first.',
  not_open: 'This workout is already done or skipped.',
} as const;

export const SHIFT_MESSAGES: Record<ShiftScheduleError, string> = {
  ...COMMON,
  before_today: 'That would move a workout to before today.',
  before_last_completed: 'That would move a workout to before your last finished one.',
  same_day: 'That would put two workouts on one day. To share a day, use Move this one only.',
};

export const MOVE_MESSAGES: Record<MoveWorkoutError, string> = {
  ...COMMON,
  before_today: 'Pick today or a later day.',
  same_date: 'It’s on that day already.',
};

const SKIP_MESSAGES: Record<SkipWorkoutError, string> = COMMON;

const UNDO_MESSAGES: Record<UndoScheduleChangeError, string> = {
  not_found: 'This change is no longer in the history.',
  plan_not_active: COMMON.plan_not_active,
  undone: 'This change has already been undone.',
  not_latest: 'Only the latest change can be undone.',
  workout_done: 'A workout it moved has been done or skipped since, so it can’t be undone.',
};

const DO_NOW_MESSAGES: Record<DoMissedNowError, string> = {
  ...START_MESSAGES,
  ...SHIFT_MESSAGES,
  not_missed: 'This workout isn’t due yet.',
};

// ── Actions ──────────────────────────────────────────────────────────────────────────────────

export type Outcome<T extends object = object> =
  ({ ok: true } & T) | { ok: false; message: string };

async function act<E extends string, P extends object>(
  db: Db,
  call: Promise<ServiceResult<E, P>>,
  messages: Record<E, string>,
): Promise<Outcome<P>> {
  const result = await call;
  if (!result.ok) return { ok: false, message: messages[result.reason] };
  // The change is saved either way; a reminder that fails to update is retried at the next reconcile.
  syncWorkoutReminder(db).catch(() => null);
  return result;
}

export interface ScheduleActions {
  /** "Do now and push the rest back" (§8.4); the screen opens the session. */
  doNow: (plannedWorkoutId: string) => Promise<Outcome<{ sessionId: string }>>;
  shift: (plannedWorkoutId: string, offsetDays: number) => Promise<Outcome>;
  move: (plannedWorkoutId: string, to: LocalDate) => Promise<Outcome>;
  skip: (plannedWorkoutId: string) => Promise<Outcome>;
  undo: (changeId: string) => Promise<Outcome>;
  busy: boolean;
}

export function useScheduleActions(): ScheduleActions {
  const db = useDb();
  const [busy, setBusy] = useState(false);
  const track = useCallback(async <T>(task: () => Promise<T>): Promise<T> => {
    setBusy(true);
    try {
      return await task();
    } finally {
      setBusy(false);
    }
  }, []);
  const doNow = useCallback(
    (plannedWorkoutId: string) =>
      track(() =>
        act(db, doMissedNow(db, { plannedWorkoutId }, serviceContext()), DO_NOW_MESSAGES),
      ),
    [db, track],
  );
  const shift = useCallback(
    (plannedWorkoutId: string, offsetDays: number) =>
      track(() =>
        act(
          db,
          shiftSchedule(db, { plannedWorkoutId, offsetDays }, serviceContext()),
          SHIFT_MESSAGES,
        ),
      ),
    [db, track],
  );
  const move = useCallback(
    (plannedWorkoutId: string, to: LocalDate) =>
      track(() =>
        act(db, moveWorkout(db, { plannedWorkoutId, to }, serviceContext()), MOVE_MESSAGES),
      ),
    [db, track],
  );
  const skip = useCallback(
    (plannedWorkoutId: string) =>
      track(() => act(db, skipWorkout(db, { plannedWorkoutId }, serviceContext()), SKIP_MESSAGES)),
    [db, track],
  );
  const undo = useCallback(
    (changeId: string) =>
      track(() => act(db, undoScheduleChange(db, { changeId }, serviceContext()), UNDO_MESSAGES)),
    [db, track],
  );
  return { doNow, shift, move, skip, undo, busy };
}

// ── Previews: the shift sheet and the move sheet (§7.9, §3.8) ─────────────────────────────────

/** A workout and the schedule it sits in, for previewing a change before it is applied. */
export interface ScheduleScopeView {
  /** The day the preview is for: a move can't go before it (FR-4.7). */
  today: LocalDate;
  workoutId: string;
  name: string;
  date: LocalDate;
  workouts: PlannedWorkout[];
  /** Workout name by cycle workout. */
  names: Map<string, string>;
  sortOrder: Map<string, number>;
}

export function useScheduleScope(
  plannedWorkoutId: string | null,
  today: LocalDate = clockToday(),
): Loaded<{ status: 'ready'; scope: ScheduleScopeView | null }> {
  const view = useLiveQuery(
    (db) => (plannedWorkoutId ? readScope(db, plannedWorkoutId, today) : Promise.resolve(null)),
    [plannedWorkoutId, today],
  );
  if (view.status !== 'ready') return view;
  return { status: 'ready', scope: view.data };
}

async function readScope(
  db: Db,
  plannedWorkoutId: string,
  today: LocalDate,
): Promise<ScheduleScopeView | null> {
  const r = repositories(db);
  const workout = await r.plannedWorkouts.get(plannedWorkoutId);
  if (!workout) return null;
  const [workouts, cycleWorkouts] = await Promise.all([
    r.plannedWorkouts.listByPlan(workout.planId),
    r.blueprints.workoutsOfPlan(workout.planId),
  ]);
  const names = await workoutNames(r, workouts);
  return {
    today,
    workoutId: workout.id,
    name: names.get(workout.cycleWorkoutId) ?? 'Workout',
    date: workout.scheduledDate,
    workouts,
    names,
    sortOrder: new Map(cycleWorkouts.map((w) => [w.id, w.sortOrder])),
  };
}

export type ShiftPreview =
  { ok: true; changes: DateChange[]; endDate: LocalDate } | { ok: false; message: string };

/** What a shift would do, or why it can't (FR-4.6): the shift sheet's live preview (§7.9). */
export function previewShift(scope: ScheduleScopeView, offsetDays: number): ShiftPreview {
  const { workouts, workoutId, today, sortOrder } = scope;
  const result = planShift(workouts, workoutId, offsetDays, today, sortOrder);
  if (result.ok) return result;
  return { ok: false, message: shiftMessage(scope, result) };
}

function shiftMessage(scope: ScheduleScopeView, result: Extract<ShiftResult, { ok: false }>) {
  if (result.reason !== 'same_day') return SHIFT_MESSAGES[result.reason];
  // AC-47: say which workout is in the way, and that it's skipped or done if it is.
  const other = scope.workouts.find((w) => w.id === result.clash.id);
  const name = other
    ? (scope.names.get(other.cycleWorkoutId) ?? 'Another workout')
    : 'Another workout';
  const state =
    other?.status === 'skipped' ? ' (skipped)' : other?.status === 'completed' ? ' (done)' : '';
  return `That would put two workouts on ${shortDay(result.clash.date)}: ${name}${state} is there already. To share a day, use Move this one only.`;
}

export type MovePreview = { ok: true; warning: string | null } | { ok: false; message: string };

/** FR-4.7, D-4: a move onto a busy day is allowed after a warning (AC-48). */
export function previewMove(scope: ScheduleScopeView, to: LocalDate): MovePreview {
  const result = planMove(scope.workouts, scope.workoutId, to, scope.today);
  if (!result.ok) return { ok: false, message: MOVE_MESSAGES[result.reason] };
  const count = result.sharesDayWith.length + 1;
  const weekday = shortDay(to).split(' ')[0];
  return { ok: true, warning: count > 1 ? `You’ll have ${count} workouts on ${weekday}` : null };
}

// ── Schedule history (FR-4.13, §7.9 section 6) ───────────────────────────────────────────────

export interface ScheduleHistoryRow {
  id: string;
  /** "Pushed back 2 days from Wed 30 Sep". */
  summary: string;
  createdAt: string;
  undone: boolean;
  /** Only the latest change not undone has one: Undo, or why it can't be undone (C-3). */
  undo: { available: true } | { available: false; why: string } | null;
}

export function useScheduleHistory(
  planId: string,
): Loaded<{ status: 'ready'; rows: ScheduleHistoryRow[] }> {
  const view = useLiveQuery((db) => readHistory(db, planId), [planId]);
  if (view.status !== 'ready') return view;
  return { status: 'ready', rows: view.data };
}

async function readHistory(db: Db, planId: string): Promise<ScheduleHistoryRow[]> {
  const r = repositories(db);
  const [plan, changes, workouts] = await Promise.all([
    r.plans.get(planId),
    r.scheduleChanges.listByPlan(planId),
    r.plannedWorkouts.listByPlan(planId),
  ]);
  const latest = changes.find((c) => c.undoneAt === null);
  return changes.map((change) => {
    let undo: ScheduleHistoryRow['undo'] = null;
    if (change === latest && plan?.status === 'active') {
      const allowed = canUndo(
        { changes: change.payload.changes, undone: false, latest: true },
        workouts,
      );
      undo = allowed.ok
        ? { available: true }
        : { available: false, why: UNDO_MESSAGES[allowed.reason] };
    }
    return {
      id: change.id,
      summary: change.summary,
      createdAt: change.createdAt,
      undone: change.undoneAt !== null,
      undo,
    };
  });
}
