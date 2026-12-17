// DESIGN §3.8: shifting and moving the schedule, and undoing a change (FR-4.5, FR-4.6, FR-4.7,
// FR-4.13, D-3, D-4, C-3). Also the derived lists the Today screen and `reconcile` act on: missed
// workouts (FR-7.6), the program's end (FR-4.14) and the next workout reminder (FR-12.5, §2.6).
import { addDays, shortDay } from '../dates';
import type { DateChange, LocalDate, Plan, PlannedWorkout } from '../types';
import { effectiveStatus } from './status';

type Scheduled = Pick<
  PlannedWorkout,
  'id' | 'scheduledDate' | 'weekIndex' | 'cycleWorkoutId' | 'status'
>;

export type ShiftResult =
  | { ok: true; changes: DateChange[]; endDate: LocalDate }
  | { ok: false; reason: 'not_open' | 'before_today' | 'before_last_completed' }
  | { ok: false; reason: 'same_day'; clash: { id: string; date: LocalDate } };

export type MoveResult =
  | { ok: true; change: DateChange; sharesDayWith: string[] }
  | { ok: false; reason: 'not_open' | 'before_today' | 'same_date' };

export type UndoResult =
  { ok: true } | { ok: false; reason: 'undone' | 'not_latest' | 'workout_done' };

export type ProgramState = 'running' | 'done' | 'ended_with_missed';

export interface Reminder {
  date: LocalDate;
  /** "HH:MM", local time. */
  time: string;
  /** The workouts that day, in schedule order. */
  names: string[];
}

/** Upcoming or missed: stored as `upcoming` (missed is derived, §3.7). */
const isOpen = (w: Pick<PlannedWorkout, 'status'>) => w.status === 'upcoming';

/**
 * Schedule order: date, then plan week, then the workout's place in the cycle (§3.8). `sortOrder`
 * maps a cycle workout to its `sort_order`; the id breaks any remaining tie, so order is stable.
 */
export function scheduleOrder(sortOrder: ReadonlyMap<string, number> = new Map()) {
  return (a: Scheduled, b: Scheduled): number =>
    a.scheduledDate.localeCompare(b.scheduledDate) ||
    a.weekIndex - b.weekIndex ||
    (sortOrder.get(a.cycleWorkoutId) ?? 0) - (sortOrder.get(b.cycleWorkoutId) ?? 0) ||
    a.id.localeCompare(b.id);
}

/**
 * FR-4.5: the anchor and every open workout after it move by `offsetDays`, keeping their order and
 * spacing; completed and skipped workouts stay. FR-4.6 and D-3 reject a shift in either direction
 * that lands on a day with a workout that isn't moving, and a pull forward that lands before today
 * or on or before the last completed workout.
 */
export function planShift(
  workouts: readonly Scheduled[],
  anchorId: string,
  offsetDays: number,
  today: LocalDate,
  sortOrder: ReadonlyMap<string, number> = new Map(),
): ShiftResult {
  const anchor = workouts.find((w) => w.id === anchorId);
  if (!anchor || !isOpen(anchor)) return { ok: false, reason: 'not_open' };

  const order = scheduleOrder(sortOrder);
  const moving = workouts.filter((w) => isOpen(w) && order(w, anchor) >= 0).sort(order);
  const still = workouts.filter((w) => !moving.includes(w)).sort(order);
  const changes =
    offsetDays === 0
      ? []
      : moving.map((w) => ({
          id: w.id,
          from: w.scheduledDate,
          to: addDays(w.scheduledDate, offsetDays),
        }));

  if (offsetDays < 0) {
    if (changes.some((c) => c.to < today)) return { ok: false, reason: 'before_today' };
    const lastCompleted = workouts
      .filter((w) => w.status === 'completed')
      .map((w) => w.scheduledDate)
      .sort()
      .at(-1);
    if (lastCompleted !== undefined && changes.some((c) => c.to <= lastCompleted)) {
      return { ok: false, reason: 'before_last_completed' };
    }
  }
  for (const change of changes) {
    const clash = still.find((w) => w.scheduledDate === change.to);
    if (clash) return { ok: false, reason: 'same_day', clash: { id: clash.id, date: change.to } };
  }

  const dateOf = new Map(changes.map((c) => [c.id, c.to]));
  const endDate = workouts
    .map((w) => dateOf.get(w.id) ?? w.scheduledDate)
    .reduce((m, d) => (d > m ? d : m));
  return { ok: true, changes, endDate };
}

/**
 * FR-4.7, D-4: one open workout to another date. Never before today. A day that already has a
 * workout is allowed after a warning, so this names the ones there (skipped ones don't count).
 */
export function planMove(
  workouts: readonly Scheduled[],
  id: string,
  to: LocalDate,
  today: LocalDate,
): MoveResult {
  const workout = workouts.find((w) => w.id === id);
  if (!workout || !isOpen(workout)) return { ok: false, reason: 'not_open' };
  if (to < today) return { ok: false, reason: 'before_today' };
  if (to === workout.scheduledDate) return { ok: false, reason: 'same_date' };
  const sharesDayWith = workouts
    .filter((w) => w.id !== id && w.scheduledDate === to && w.status !== 'skipped')
    .map((w) => w.id);
  return { ok: true, change: { id, from: workout.scheduledDate, to }, sharesDayWith };
}

/**
 * C-3: only the latest change not yet undone, and only while none of the workouts it moved has
 * been completed or skipped since. A workout deleted since then is ignored.
 */
export function canUndo(
  change: { changes: readonly DateChange[]; undone: boolean; latest: boolean },
  workouts: readonly Pick<PlannedWorkout, 'id' | 'status'>[],
): UndoResult {
  if (change.undone) return { ok: false, reason: 'undone' };
  if (!change.latest) return { ok: false, reason: 'not_latest' };
  const ids = new Set(change.changes.map((c) => c.id));
  if (workouts.some((w) => ids.has(w.id) && !isOpen(w))) {
    return { ok: false, reason: 'workout_done' };
  }
  return { ok: true };
}

/** FR-7.6: the workouts shown as missed (§3.7), oldest first. */
export function missedWorkouts<W extends Scheduled>(
  workouts: readonly W[],
  today: LocalDate,
  plan: Pick<Plan, 'status' | 'pausedOn' | 'endedOn'>,
  inProgressIds: ReadonlySet<string> = new Set(),
): W[] {
  return workouts
    .filter((w) => effectiveStatus(w, today, plan, inProgressIds.has(w.id)) === 'missed')
    .sort(scheduleOrder());
}

/**
 * FR-4.14, §2.5 step 3: `done` once every workout is completed or skipped; `ended_with_missed`
 * once nothing is left to do today or later but some are missed. Otherwise `running`.
 */
export function programState(
  workouts: readonly Scheduled[],
  today: LocalDate,
  inProgressIds: ReadonlySet<string> = new Set(),
): ProgramState {
  const open = workouts.filter(isOpen);
  if (workouts.length === 0) return 'running';
  if (open.length === 0) return 'done';
  const stillToDo = open.some((w) => w.scheduledDate >= today || inProgressIds.has(w.id));
  return stillToDo ? 'running' : 'ended_with_missed';
}

/**
 * FR-12.5, §2.6: the workout-day reminder goes off at `reminderTime` on the next day with an open
 * workout. Today counts only while the reminder time is still ahead of `nowTime` ("HH:MM").
 */
export function nextReminder(
  workouts: readonly (Scheduled & { name: string })[],
  today: LocalDate,
  nowTime: string,
  reminderTime: string,
): Reminder | null {
  const due = workouts
    .filter(isOpen)
    .filter((w) => w.scheduledDate > today || (w.scheduledDate === today && reminderTime > nowTime))
    .sort(scheduleOrder());
  const first = due[0];
  if (!first) return null;
  return {
    date: first.scheduledDate,
    time: reminderTime,
    names: due.filter((w) => w.scheduledDate === first.scheduledDate).map((w) => w.name),
  };
}

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

/** A shift's line in the schedule history (FR-4.13): "Pushed back 2 days from Wed 30 Sep". */
export function describeShift(offsetDays: number, from: LocalDate): string {
  return offsetDays < 0
    ? `Pulled forward ${days(-offsetDays)} from ${shortDay(from)}`
    : `Pushed back ${days(offsetDays)} from ${shortDay(from)}`;
}

/** A single move's line: "Moved Full body A from Wed 30 Sep to Fri 2 Oct". */
export function describeMove(name: string, from: LocalDate, to: LocalDate): string {
  return `Moved ${name} from ${shortDay(from)} to ${shortDay(to)}`;
}
