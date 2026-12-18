// "Duplicate workout" (FR-2.15, DESIGN §4.4 `duplicateWorkout`): an independent copy of a
// workout's exercises and sets, on no day yet, so its appearances can differ (a heavier Monday
// and a lighter Friday). On a running plan the copy gets its own double-progression tracks,
// seeded with the original's working loads.
import { NEW_PROGRESSION } from '@/core/doubleProgression';
import type { Db } from '@/data/db';
import { repositories } from '@/data/repositories';

import { afterContentChange, ownWorkout } from './blueprintAccess';
import { exclusive, type ServiceContext, type ServiceResult } from './context';
import { isTracked } from './doubleProgression';

export type DuplicateWorkoutResult = ServiceResult<
  'not_found' | 'plan_ended',
  { workoutId: string }
>;

export function duplicateWorkout(
  db: Db,
  input: { planId: string; workoutId: string },
  ctx: ServiceContext,
): Promise<DuplicateWorkoutResult> {
  return exclusive(db, async (tx) => {
    const r = repositories(tx);
    const plan = await r.plans.get(input.planId);
    if (!plan) return { ok: false, reason: 'not_found' };
    if (plan.status === 'completed' || plan.status === 'abandoned') {
      return { ok: false, reason: 'plan_ended' };
    }
    const owned = await ownWorkout(r, plan, input.workoutId);
    if (!owned) return { ok: false, reason: 'not_found' };
    const { workout, phase } = owned;

    const siblings = (await r.blueprints.workoutsOfPlan(plan.id)).filter(
      (w) => w.phaseId === workout.phaseId,
    );
    const workoutId = ctx.newId();
    await r.blueprints.insertWorkout({
      ...workout,
      id: workoutId,
      name: `${workout.name} (copy)`,
      sortOrder: Math.max(...siblings.map((w) => w.sortOrder)) + 1,
    });

    const groups = new Map<string, string>();
    const tracks = await r.progression.getMany(
      (await r.blueprints.exercisesOfWorkout(workout.id)).map((e) => e.id),
    );
    const copies: string[] = [];
    for (const e of await r.blueprints.exercisesOfWorkout(workout.id)) {
      const id = ctx.newId();
      copies.push(id);
      const group = e.supersetGroup;
      if (group !== null && !groups.has(group)) groups.set(group, ctx.newId());
      await r.blueprints.insertExercise({
        ...e,
        id,
        cycleWorkoutId: workoutId,
        supersetGroup: group === null ? null : groups.get(group)!,
      });
      const sets = await r.blueprints.setsOfExercise(e.id);
      for (const s of sets)
        await r.blueprints.insertSet({ ...s, id: ctx.newId(), cycleExerciseId: id });
      // §4.4: the copy's own track starts from the original's working load.
      const track = tracks.get(e.id);
      if (track && isTracked(sets)) {
        await r.progression.insertMany([
          {
            ...NEW_PROGRESSION,
            cycleExerciseId: id,
            planId: plan.id,
            workingLoadKg: track.workingLoadKg,
          },
        ]);
      }
    }
    await afterContentChange(r, plan, phase, copies, ctx);
    await r.plans.update(plan.id, { updatedAt: ctx.now });
    return { ok: true, workoutId };
  });
}
