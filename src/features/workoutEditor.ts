// The builder's workout editor (DESIGN §7.10; FR-1.7, FR-2.4, FR-2.6, FR-2.7, FR-2.15, D-19, D-20):
// a workout's exercises in order, each with its sets as the editor changes them, where the workout
// is used, and its supersets. Reads and words; the rules live in src/core/builder.
import {
  allSame,
  canBePercentBased,
  keptForHistory,
  loadTypesFor,
  toDisplay,
  whereUsed,
  type SetInput,
  type SkillShape,
  type Unit,
} from '@/core';
import type { LoadType, TrackingType } from '@/core/types';
import type { Db } from '@/data/db';
import { repositories } from '@/data/repositories';

import { useLiveQuery } from './useLiveQuery';

export interface EditorSetView {
  /** "Warm-up", "Top set", "Set 2". */
  label: string;
  /** "5 reps · 80% TM · RPE 7–8". */
  text: string;
}

export interface EditorExerciseView {
  id: string;
  skillId: string;
  name: string;
  skill: SkillShape;
  loadTypes: LoadType[];
  /** The sets as stored, for the editor to change and send back whole. */
  sets: SetInput[];
  rows: EditorSetView[];
  /** "Same for all sets" starts ticked when the straight sets match (§7.10). */
  same: boolean;
  /** "3 × 5 · 75% TM · RPE 7–8", or "5 sets · 1 warm-up". */
  summary: string;
  /** "Add top set" for a %-based exercise without one (§7.10). */
  canAddTopSet: boolean;
  restSec: number | null;
  notes: string | null;
  supersetGroup: string | null;
  /** "Superset with Bench press". */
  supersetText: string | null;
  first: boolean;
  last: boolean;
  /** The skill's weight increment in the display unit, the ± step for a fixed load. */
  increment: number;
}

export interface WorkoutEditorView {
  planId: string;
  workoutId: string;
  name: string;
  phaseName: string;
  /** "Mon and Fri in week A, Wed in week B", or "Not on any day". */
  usedOn: string;
  deletable: boolean;
  /** A deload's workouts are regenerated when its settings change (D-48). */
  isDeload: boolean;
  ended: boolean;
  unit: Unit;
  defaultRestSec: number;
  exercises: EditorExerciseView[];
}

export type WorkoutEditorScreenView =
  | { status: 'loading' }
  | { status: 'failed'; error: Error }
  | { status: 'ready'; workout: WorkoutEditorView | null };

export function useWorkoutEditor(planId: string, workoutId: string): WorkoutEditorScreenView {
  const view = useLiveQuery((db) => readWorkoutEditor(db, planId, workoutId), [planId, workoutId]);
  if (view.status === 'loading' || view.status === 'failed') return view;
  return { status: 'ready', workout: view.data };
}

const trim = (n: number) => Number(n.toFixed(2));
const span = (min: number | null, max: number | null) =>
  min === null || max === null || min === max ? `${max ?? min}` : `${min}–${max}`;

const LOADED: readonly TrackingType[] = ['weight_reps', 'bodyweight_plus_load'];

/** One set's prescription in plain words (§7.10). */
export function setText(set: SetInput, trackingType: TrackingType, unit: Unit): string {
  const parts: string[] = [];
  if (set.repsMin !== null || set.repsMax !== null) {
    const reps = span(set.repsMin, set.repsMax);
    parts.push(`${reps}${set.isAmrap ? '+' : ''} ${reps === '1' && !set.isAmrap ? 'rep' : 'reps'}`);
  }
  if (set.targetTimeSec !== null) parts.push(`${set.targetTimeSec} s`);
  switch (set.loadType) {
    case 'percent_tm':
    case 'top_set':
      parts.push(`${trim((set.loadPercent ?? 0) * 100)}% TM`);
      break;
    case 'double_progression':
      parts.push('double progression');
      break;
    case 'fixed': {
      const shown = trim(toDisplay(set.fixedLoadKg ?? 0, unit));
      parts.push(
        trackingType === 'bodyweight_plus_load'
          ? `BW ${shown < 0 ? '' : '+'}${shown} ${unit}`
          : `${shown} ${unit}`,
      );
      break;
    }
    case 'bodyweight':
      if (LOADED.includes(trackingType)) parts.push('bodyweight');
  }
  if (set.targetRpeMax !== null) parts.push(`RPE ${span(set.targetRpeMin, set.targetRpeMax)}`);
  if (parts.length === 0) parts.push('done');
  return parts.join(' · ');
}

function rows(sets: readonly SetInput[], trackingType: TrackingType, unit: Unit): EditorSetView[] {
  let working = 0;
  return sets.map((s) => ({
    label: s.isWarmup ? 'Warm-up' : s.loadType === 'top_set' ? 'Top set' : `Set ${++working}`,
    text: setText(s, trackingType, unit),
  }));
}

function summary(sets: readonly SetInput[], trackingType: TrackingType, unit: Unit): string {
  const working = sets.filter((s) => !s.isWarmup);
  const warmups = sets.length - working.length;
  const first = working[0];
  const plain =
    first && allSame(working) && working.every((s) => s.loadType === first.loadType)
      ? `${working.length} × ${setText(first, trackingType, unit)}`
      : `${working.length} ${working.length === 1 ? 'set' : 'sets'}`;
  return warmups > 0 ? `${plain} · ${warmups} warm-up${warmups === 1 ? '' : 's'}` : plain;
}

export async function readWorkoutEditor(
  db: Db,
  planId: string,
  workoutId: string,
): Promise<WorkoutEditorView | null> {
  const r = repositories(db);
  const [plan, workout, settings] = await Promise.all([
    r.plans.get(planId),
    r.blueprints.workout(workoutId),
    r.settings.get(),
  ]);
  if (!plan || !workout || workout.kind !== 'normal') return null;
  const phase = await r.blueprints.phase(workout.phaseId);
  if (!phase || phase.planId !== planId) return null;
  const [slots, planned] = await Promise.all([
    r.blueprints.slotsOfPlan(planId),
    r.plannedWorkouts.listByPlan(planId),
  ]);
  const exercises = await r.blueprints.exercisesOfWorkout(workoutId);
  const skills = new Map(
    (await r.skills.getMany([...new Set(exercises.map((e) => e.skillId))])).map((s) => [s.id, s]),
  );
  const unit = settings.unit;
  const views: EditorExerciseView[] = [];
  for (const [i, e] of exercises.entries()) {
    const skill = skills.get(e.skillId);
    if (!skill) continue;
    const sets = (await r.blueprints.setsOfExercise(e.id)).map(
      ({ id: _id, cycleExerciseId: _e, setIndex: _i, ...s }) => s,
    );
    const partners = exercises.filter(
      (o) => o.id !== e.id && e.supersetGroup !== null && o.supersetGroup === e.supersetGroup,
    );
    const increment =
      unit === 'kg'
        ? (skill.loadIncrementKg ?? settings.weightIncrementKg)
        : (skill.loadIncrementLb ?? settings.weightIncrementLb);
    views.push({
      id: e.id,
      skillId: e.skillId,
      name: skill.name,
      skill,
      loadTypes: loadTypesFor(skill),
      sets,
      rows: rows(sets, skill.trackingType, unit),
      same: allSame(sets),
      summary: summary(sets, skill.trackingType, unit),
      canAddTopSet: canBePercentBased(skill) && !sets.some((s) => s.loadType === 'top_set'),
      restSec: e.restSec,
      notes: e.notes,
      supersetGroup: e.supersetGroup,
      supersetText:
        partners.length > 0
          ? `Superset with ${partners.map((p) => skills.get(p.skillId)?.name ?? 'an exercise').join(' and ')}`
          : null,
      first: i === 0,
      last: i === exercises.length - 1,
      increment,
    });
  }
  const kept =
    plan.status !== 'draft' &&
    keptForHistory([workout], slots, new Set(planned.map((w) => w.cycleWorkoutId))).length > 0;
  return {
    planId,
    workoutId,
    name: workout.name,
    phaseName: phase.name,
    usedOn:
      whereUsed(workoutId, slots, phase.cycleLengthWeeks, settings.weekStart) ?? 'Not on any day',
    deletable: !kept,
    isDeload: phase.type === 'deload',
    ended: plan.status === 'completed' || plan.status === 'abandoned',
    unit,
    defaultRestSec: settings.defaultRestSec,
    exercises: views,
  };
}
