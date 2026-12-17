// DESIGN §3.3 and §7.2 — what Today shows (FR-7.2, FR-7.4, FR-7.5, FR-7.8; C-9).
import { increaseKg, progressionKey } from './doubleProgression';
import { LOADED_TRACKING as LOADED } from './tracking';
import { prescribedLoadKg, tmKg } from './loads';
import { incrementFor } from './rounding';
import { effectiveStatus, type EffectiveStatus } from './schedule/status';
import { addDays } from './dates';
import { calendarWeekStart } from './week';
import type {
  CycleExercise,
  CycleSet,
  DoubleProgressionState,
  IncrementSettings,
  LocalDate,
  PhaseLoadSettings,
  Plan,
  PlannedWorkout,
  Skill,
  Unit,
} from './types';

/** One `one_rep_max_history` row of this plan, as far as §3.3 needs it. */
export interface OneRmRow {
  oneRmKg: number;
  /** D-2: derived; null when it can't apply to a plan week. */
  effectiveFromWeekIndex: number | null;
  setAt: string;
}

/**
 * The 1RM for a cycle (§3.3): among rows effective by the cycle's first week, the highest
 * effective week wins, then the latest `set_at` (C-9). Without one, the starting 1RM.
 */
export function oneRmForCycle(
  rows: readonly OneRmRow[],
  startingOneRmKg: number | null,
  firstWeekOfCycle: number,
): number | null {
  let best: OneRmRow | null = null;
  for (const row of rows) {
    const week = row.effectiveFromWeekIndex;
    if (week === null || week > firstWeekOfCycle) continue;
    const bestWeek = best?.effectiveFromWeekIndex ?? 0;
    if (best === null || week > bestWeek || (week === bestWeek && row.setAt > best.setAt)) {
      best = row;
    }
  }
  return best?.oneRmKg ?? startingOneRmKg;
}

/**
 * §7.2: 40 s per set plus the rest after every set except each exercise's last, rounded to the
 * nearest 5 minutes.
 */
export function estimatedDurationMin(
  exercises: readonly { sets: number; restSec: number }[],
): number {
  const seconds = exercises.reduce(
    (sum, e) => sum + (e.sets > 0 ? e.sets * 40 + (e.sets - 1) * e.restSec : 0),
    0,
  );
  return Math.round(seconds / 60 / 5) * 5;
}

export type TodayCard =
  | { kind: 'no_plan' }
  | { kind: 'in_progress'; workout: PlannedWorkout }
  | { kind: 'workout'; workout: PlannedWorkout }
  | { kind: 'completed'; workout: PlannedWorkout }
  | { kind: 'rest'; next: PlannedWorkout | null };

export interface TodayInput {
  hasPlan: boolean;
  workouts: readonly PlannedWorkout[];
  today: LocalDate;
  inProgressWorkoutId: string | null;
}

/** §7.2: in-progress session → today's workout → completed today → rest day → no plan. */
export function todayCard({
  hasPlan,
  workouts,
  today,
  inProgressWorkoutId,
}: TodayInput): TodayCard {
  if (!hasPlan) return { kind: 'no_plan' };

  const inProgress = workouts.find((w) => w.id === inProgressWorkoutId);
  if (inProgress) return { kind: 'in_progress', workout: inProgress };

  const todays = workouts.filter((w) => w.scheduledDate === today);
  const open = todays.find((w) => w.status === 'upcoming');
  if (open) return { kind: 'workout', workout: open };
  const done = todays.find((w) => w.status === 'completed');
  if (done) return { kind: 'completed', workout: done };

  const next = workouts
    .filter((w) => w.status === 'upcoming' && w.scheduledDate > today)
    .reduce<PlannedWorkout | null>(
      (soonest, w) => (soonest === null || w.scheduledDate < soonest.scheduledDate ? w : soonest),
      null,
    );
  return { kind: 'rest', next };
}

/** What a row needs to know about its skill. */
export type RowSkill = Pick<
  Skill,
  'name' | 'trackingType' | 'loadConvention' | 'loadIncrementKg' | 'loadIncrementLb'
>;

export interface WorkoutRowsInput {
  exercises: readonly { exercise: CycleExercise; sets: readonly CycleSet[] }[];
  skills: ReadonlyMap<string, RowSkill>;
  planSkills: ReadonlyMap<string, { tmPercent: number | null; startingOneRmKg: number | null }>;
  oneRmRows: ReadonlyMap<string, readonly OneRmRow[]>;
  defaultTmPercent: number;
  firstWeekOfCycle: number;
  phase: PhaseLoadSettings;
  unit: Unit;
  increments: IncrementSettings;
  defaultRestSec: number;
  /** Double-progression tracks by cycle exercise (§3.12); a deload reads its source's. */
  dpStates?: ReadonlyMap<string, DoubleProgressionState>;
  /** Each skill's last logged working load, for a track with no history (D-39). */
  lastLoads?: ReadonlyMap<string, number>;
}

/** A run of consecutive working sets with the same prescription (D-45). */
export interface SetGroup {
  sets: number;
  /** null when the set has neither reps nor a time, e.g. a completion-only item. */
  target: { reps: readonly [number] | readonly [number, number] } | { seconds: number } | null;
  /**
   * null when there is no load to show: tracked without one (time, reps only, completion only), or
   * not calculable yet (no 1RM, or double progression with no history). `kg` is null only for
   * sets prescribed as bodyweight, which show as "BW".
   */
  load: { kg: number | null; perSide: boolean; added: boolean } | null;
  /** The target RPE; a lone bound is used as both ends (D-36, AC-71). */
  rpe: { min: number; max: number } | null;
  /** A top set's RPE is its prescription and its load a pre-fill (D-19). */
  topSet: boolean;
  /** "60 kg ↑": a double-progression increase waits to be lifted (§7.2, FR-3.15). */
  increased: boolean;
}

export interface WorkoutRow {
  exerciseId: string;
  name: string;
  /** Working sets; warm-ups aren't counted. */
  sets: number;
  /** One group when the working sets are uniform, one per run when they differ, none without any. */
  groups: SetGroup[];
  restSec: number;
  inSuperset: boolean;
}

/**
 * Today's exercise list (FR-7.2): working sets × target × calculated load, a line per run of
 * identical sets (D-45). Loads follow §3.3 with the cycle's 1RM (C-9), and double progression reads
 * the workout's track (§3.12).
 */
export function workoutRows(input: WorkoutRowsInput): WorkoutRow[] {
  return input.exercises.map(({ exercise, sets }) => {
    const skill = input.skills.get(exercise.skillId);
    const working = sets.filter((s) => !s.isWarmup);
    const track = input.dpStates?.get(progressionKey(exercise)) ?? null;
    const planSkill = input.planSkills.get(exercise.skillId);
    const oneRm = oneRmForCycle(
      input.oneRmRows.get(exercise.skillId) ?? [],
      planSkill?.startingOneRmKg ?? null,
      input.firstWeekOfCycle,
    );

    const group = (first: CycleSet, count: number): SetGroup => {
      let load: SetGroup['load'] = null;
      if (skill && LOADED.has(skill.trackingType)) {
        const needsTm = first.loadType === 'percent_tm' || first.loadType === 'top_set';
        const kg =
          needsTm && oneRm === null
            ? null
            : prescribedLoadKg(first, {
                tmKg:
                  oneRm === null ? 0 : tmKg(oneRm, planSkill?.tmPercent ?? input.defaultTmPercent),
                unit: input.unit,
                increment: incrementFor(skill, input.increments, input.unit),
                phase: input.phase,
                dpState: track,
                lastLoadKg: input.lastLoads?.get(exercise.skillId) ?? null,
              });
        if (kg !== null || first.loadType === 'bodyweight') {
          load = {
            kg,
            perSide: skill.loadConvention === 'per_side',
            added: skill.trackingType === 'bodyweight_plus_load',
          };
        }
      }

      const target: SetGroup['target'] =
        first.targetTimeSec != null
          ? { seconds: first.targetTimeSec }
          : first.repsMin != null && first.repsMax != null && first.repsMax !== first.repsMin
            ? { reps: [first.repsMin, first.repsMax] }
            : first.repsMin != null
              ? { reps: [first.repsMin] }
              : null;
      const rpeMin = first.targetRpeMin ?? first.targetRpeMax;
      const rpeMax = first.targetRpeMax ?? first.targetRpeMin;

      return {
        sets: count,
        target,
        load,
        rpe: rpeMin !== null && rpeMax !== null ? { min: rpeMin, max: rpeMax } : null,
        topSet: first.loadType === 'top_set',
        // Paused in deloads, so a deload copy never shows one (FR-3.15).
        increased:
          load !== null &&
          input.phase.type === 'training' &&
          first.loadType === 'double_progression' &&
          track !== null &&
          increaseKg(track) !== null,
      };
    };

    const runs: { first: CycleSet; count: number }[] = [];
    for (const set of working) {
      const last = runs.at(-1);
      if (last && samePrescription(last.first, set)) last.count += 1;
      else runs.push({ first: set, count: 1 });
    }

    return {
      exerciseId: exercise.id,
      name: skill?.name ?? 'Unknown exercise',
      sets: working.length,
      groups: runs.map((r) => group(r.first, r.count)),
      restSec: exercise.restSec ?? input.defaultRestSec,
      inSuperset: exercise.supersetGroup !== null,
    };
  });
}

/** Two working sets read the same on Today when everything that is shown about them matches. */
function samePrescription(a: CycleSet, b: CycleSet): boolean {
  return (
    a.loadType === b.loadType &&
    a.loadPercent === b.loadPercent &&
    a.fixedLoadKg === b.fixedLoadKg &&
    a.repsMin === b.repsMin &&
    a.repsMax === b.repsMax &&
    a.isAmrap === b.isAmrap &&
    a.targetTimeSec === b.targetTimeSec &&
    a.targetRpeMin === b.targetRpeMin &&
    a.targetRpeMax === b.targetRpeMax
  );
}

export type StripStatus = EffectiveStatus | 'rest';

/**
 * The calendar week around today for the week strip (FR-8.1, §7.2), starting on the week-start
 * day. A day with no workout is a rest day; with two (D-4), the first in schedule order shows.
 */
export function weekDays(
  workouts: readonly PlannedWorkout[],
  today: LocalDate,
  weekStart: 0 | 1,
  plan: Pick<Plan, 'status' | 'pausedOn' | 'endedOn'>,
  inProgressWorkoutId: string | null,
): { date: LocalDate; status: StripStatus }[] {
  const start = calendarWeekStart(today, weekStart);
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(start, i);
    const workout = workouts.find((w) => w.scheduledDate === date);
    return {
      date,
      status: workout
        ? effectiveStatus(workout, today, plan, workout.id === inProgressWorkoutId)
        : 'rest',
    };
  });
}
