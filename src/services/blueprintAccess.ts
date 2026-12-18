// Shared lookups for the builder's services (DESIGN §7.10, §4.4): every id an edit names must
// belong to the plan being edited, and some edits depend on whether the plan has started.
import { NEW_PROGRESSION } from '@/core/doubleProgression';
import type { CycleExercise, CycleSlot, CycleWorkout, Phase, Plan } from '@/core/types';
import type { Repositories } from '@/data/repositories';

import type { ServiceContext } from './context';
import { isTracked } from './doubleProgression';
import { syncPlanSkills } from './planSkills';

export interface Owned {
  phases: Phase[];
  phase: Phase;
}

/** The plan's phases, and the one given if it owns a blueprint (an original or a deload). */
export async function blueprintPhase(
  r: Repositories,
  plan: Plan,
  phaseId: string,
): Promise<Owned | null> {
  const phases = await r.blueprints.phasesOfPlan(plan.id);
  const phase = phases.find((p) => p.id === phaseId && p.continuesPhaseId === null);
  return phase ? { phases, phase } : null;
}

export async function ownWorkout(
  r: Repositories,
  plan: Plan,
  workoutId: string,
): Promise<(Owned & { workout: CycleWorkout }) | null> {
  const workout = await r.blueprints.workout(workoutId);
  const owned = workout ? await blueprintPhase(r, plan, workout.phaseId) : null;
  return owned && workout && workout.kind === 'normal' ? { ...owned, workout } : null;
}

export async function ownExercise(
  r: Repositories,
  plan: Plan,
  exerciseId: string,
): Promise<(Owned & { workout: CycleWorkout; exercise: CycleExercise }) | null> {
  const exercise = await r.blueprints.exercise(exerciseId);
  const owned = exercise ? await ownWorkout(r, plan, exercise.cycleWorkoutId) : null;
  return owned && exercise ? { ...owned, exercise } : null;
}

/** A slot of the plan that is still in use: a retired one is history (C-5). */
export async function ownSlot(
  r: Repositories,
  plan: Plan,
  slotId: string,
): Promise<(Owned & { slot: CycleSlot }) | null> {
  const slot = await r.blueprints.slot(slotId);
  if (!slot || slot.retiredFromGroupWeek !== null) return null;
  const owned = await blueprintPhase(r, plan, slot.phaseId);
  return owned ? { ...owned, slot } : null;
}

/**
 * FR-3.3b: 1RMs, TM % and increase rules can change until the plan's first session is logged.
 * A session in progress counts, since it has already snapshotted its loads.
 */
export async function rulesOpen(r: Repositories, plan: Plan): Promise<boolean> {
  return plan.status === 'draft' || (await r.sessions.ofPlan(plan.id)).length === 0;
}

/**
 * After an exercise's content changes: the plan's 1RM lifts follow its %-based sets (FR-3.3),
 * and on a running plan a new double-progression exercise in a training phase gets its own
 * empty track, as `startPlan` gives every one (§3.12, §8.1 step 5).
 */
export async function afterContentChange(
  r: Repositories,
  plan: Plan,
  phase: Phase,
  exerciseIds: readonly string[],
  ctx: ServiceContext,
): Promise<void> {
  await syncPlanSkills(r, plan, ctx);
  if (plan.status === 'draft' || phase.type !== 'training') return;
  const tracks = await r.progression.getMany(exerciseIds);
  for (const id of exerciseIds) {
    if (tracks.has(id) || !isTracked(await r.blueprints.setsOfExercise(id))) continue;
    await r.progression.insertMany([{ ...NEW_PROGRESSION, cycleExerciseId: id, planId: plan.id }]);
  }
}
