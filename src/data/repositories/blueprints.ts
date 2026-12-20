// The blueprint shared by templates and plans: phases, increase rules, workouts, slots,
// exercises and sets (DESIGN §4.1, D-20). A continuation reads its blueprint from its original
// phase (DESIGN §4.4); callers pass that phase's id.
import { and, asc, eq, getTableColumns, inArray } from 'drizzle-orm';

import type {
  CycleExercise,
  CycleSet,
  CycleSlot,
  CycleWorkout,
  IncreaseRule,
  Phase,
} from '@/core/types';

import type { Orm } from '../orm';
import {
  cycleExercise,
  cycleSet,
  cycleSlot,
  cycleWorkout,
  increaseRule,
  phase,
  plan,
} from '../schema';

export type PhasePatch = Partial<Omit<Phase, 'id' | 'templateId' | 'planId'>>;
export type WorkoutPatch = Partial<Pick<CycleWorkout, 'name' | 'sortOrder'>>;
export type SlotPatch = Partial<
  Pick<CycleSlot, 'weekday' | 'cycleWorkoutId' | 'retiredFromGroupWeek' | 'sortOrder'>
>;
export type ExercisePatch = Partial<
  Pick<CycleExercise, 'sortOrder' | 'supersetGroup' | 'restSec' | 'notes'>
>;
export type IncreaseRulePatch = Partial<Omit<IncreaseRule, 'id' | 'phaseId' | 'skillId'>>;

export interface BlueprintExercise {
  exercise: CycleExercise;
  sets: CycleSet[];
}

export interface BlueprintWorkout {
  workout: CycleWorkout;
  exercises: BlueprintExercise[];
}

/** Everything one phase defines, each level in sort order. */
export interface Blueprint {
  phase: Phase;
  increaseRules: IncreaseRule[];
  workouts: BlueprintWorkout[];
  slots: CycleSlot[];
}

export function blueprintRepository(o: Orm) {
  return {
    async phase(id: string): Promise<Phase | null> {
      return (await o.query.phase.findFirst({ where: eq(phase.id, id) })) ?? null;
    },

    /** D-49: the names of draft, active and paused plans whose workouts use a skill, one per plan. */
    async openPlanNamesUsingSkill(skillId: string): Promise<string[]> {
      const rows = await o
        .selectDistinct({ id: plan.id, name: plan.name, createdAt: plan.createdAt })
        .from(cycleExercise)
        .innerJoin(cycleWorkout, eq(cycleExercise.cycleWorkoutId, cycleWorkout.id))
        .innerJoin(phase, eq(cycleWorkout.phaseId, phase.id))
        .innerJoin(plan, eq(phase.planId, plan.id))
        .where(
          and(
            eq(cycleExercise.skillId, skillId),
            inArray(plan.status, ['draft', 'active', 'paused']),
          ),
        )
        .orderBy(asc(plan.createdAt), asc(plan.id));
      return rows.map((r) => r.name);
    },

    async phasesOfPlan(planId: string): Promise<Phase[]> {
      return o.select().from(phase).where(eq(phase.planId, planId)).orderBy(asc(phase.sortOrder));
    },

    async phasesOfTemplate(templateId: string): Promise<Phase[]> {
      return o
        .select()
        .from(phase)
        .where(eq(phase.templateId, templateId))
        .orderBy(asc(phase.sortOrder));
    },

    async insertPhase(row: Phase): Promise<void> {
      await o.insert(phase).values(row);
    },

    async updatePhase(id: string, patch: PhasePatch): Promise<void> {
      await o.update(phase).set(patch).where(eq(phase.id, id));
    },

    /** Its workouts, slots, exercises, sets and rules go with it (ON DELETE CASCADE). */
    async deletePhase(id: string): Promise<void> {
      await o.delete(phase).where(eq(phase.id, id));
    },

    async insertIncreaseRule(row: IncreaseRule): Promise<void> {
      await o.insert(increaseRule).values(row);
    },

    async updateIncreaseRule(id: string, patch: IncreaseRulePatch): Promise<void> {
      await o.update(increaseRule).set(patch).where(eq(increaseRule.id, id));
    },

    async deleteIncreaseRule(id: string): Promise<void> {
      await o.delete(increaseRule).where(eq(increaseRule.id, id));
    },

    async increaseRule(phaseId: string, skillId: string): Promise<IncreaseRule | null> {
      return (
        (await o.query.increaseRule.findFirst({
          where: and(eq(increaseRule.phaseId, phaseId), eq(increaseRule.skillId, skillId)),
        })) ?? null
      );
    },

    /** Every per-skill increase rule of a plan's phases (FR-3.5). */
    async increaseRulesOfPlan(planId: string): Promise<IncreaseRule[]> {
      return o
        .select(getTableColumns(increaseRule))
        .from(increaseRule)
        .innerJoin(phase, eq(increaseRule.phaseId, phase.id))
        .where(eq(phase.planId, planId))
        .orderBy(asc(increaseRule.phaseId), asc(increaseRule.skillId));
    },

    async insertWorkout(row: CycleWorkout): Promise<void> {
      await o.insert(cycleWorkout).values(row);
    },

    async workout(id: string): Promise<CycleWorkout | null> {
      return (await o.query.cycleWorkout.findFirst({ where: eq(cycleWorkout.id, id) })) ?? null;
    },

    async updateWorkout(id: string, patch: WorkoutPatch): Promise<void> {
      await o.update(cycleWorkout).set(patch).where(eq(cycleWorkout.id, id));
    },

    /** Its slots, exercises and sets go with it; planned workouts must not refer to it (C-5). */
    async deleteWorkout(id: string): Promise<void> {
      await o.delete(cycleWorkout).where(eq(cycleWorkout.id, id));
    },

    async insertSlot(row: CycleSlot): Promise<void> {
      await o.insert(cycleSlot).values(row);
    },

    async slot(id: string): Promise<CycleSlot | null> {
      return (await o.query.cycleSlot.findFirst({ where: eq(cycleSlot.id, id) })) ?? null;
    },

    /** Pins a slot to a weekday (FR-4.2), points it at another workout, or retires it (C-5). */
    async updateSlot(id: string, patch: SlotPatch): Promise<void> {
      await o.update(cycleSlot).set(patch).where(eq(cycleSlot.id, id));
    },

    /** Only for a slot no planned workout refers to (C-5). */
    async deleteSlot(id: string): Promise<void> {
      await o.delete(cycleSlot).where(eq(cycleSlot.id, id));
    },

    /** Every workout of every phase of a plan, for names and schedule order (§3.8). */
    async workoutsOfPlan(planId: string): Promise<CycleWorkout[]> {
      const rows = await o
        .select({ workout: cycleWorkout })
        .from(cycleWorkout)
        .innerJoin(phase, eq(phase.id, cycleWorkout.phaseId))
        .where(eq(phase.planId, planId))
        .orderBy(asc(phase.sortOrder), asc(cycleWorkout.sortOrder));
      return rows.map((r) => r.workout);
    },

    /** Every slot of every phase of a plan, in phase then cycle-week order. */
    async slotsOfPlan(planId: string): Promise<CycleSlot[]> {
      const rows = await o
        .select({ slot: cycleSlot })
        .from(cycleSlot)
        .innerJoin(phase, eq(phase.id, cycleSlot.phaseId))
        .where(eq(phase.planId, planId))
        .orderBy(asc(phase.sortOrder), asc(cycleSlot.cycleWeekIndex), asc(cycleSlot.sortOrder));
      return rows.map((r) => r.slot);
    },

    async insertExercise(row: CycleExercise): Promise<void> {
      await o.insert(cycleExercise).values(row);
    },

    async exercise(id: string): Promise<CycleExercise | null> {
      return (await o.query.cycleExercise.findFirst({ where: eq(cycleExercise.id, id) })) ?? null;
    },

    async exercisesOfWorkout(workoutId: string): Promise<CycleExercise[]> {
      return o
        .select()
        .from(cycleExercise)
        .where(eq(cycleExercise.cycleWorkoutId, workoutId))
        .orderBy(asc(cycleExercise.sortOrder));
    },

    async updateExercise(id: string, patch: ExercisePatch): Promise<void> {
      await o.update(cycleExercise).set(patch).where(eq(cycleExercise.id, id));
    },

    /** Its sets and double-progression track go with it; sessions keep their copies (FR-2.9). */
    async deleteExercise(id: string): Promise<void> {
      await o.delete(cycleExercise).where(eq(cycleExercise.id, id));
    },

    async insertSet(row: CycleSet): Promise<void> {
      await o.insert(cycleSet).values(row);
    },

    async setsOfExercise(exerciseId: string): Promise<CycleSet[]> {
      return o
        .select()
        .from(cycleSet)
        .where(eq(cycleSet.cycleExerciseId, exerciseId))
        .orderBy(asc(cycleSet.setIndex));
    },

    /** Set logs snapshot their prescription (FR-3.12), so nothing refers to these rows. */
    async replaceSets(exerciseId: string, rows: readonly CycleSet[]): Promise<void> {
      await o.delete(cycleSet).where(eq(cycleSet.cycleExerciseId, exerciseId));
      for (const row of rows) await o.insert(cycleSet).values(row);
    },

    async loadBlueprint(phaseId: string): Promise<Blueprint | null> {
      const owner = await this.phase(phaseId);
      if (!owner) return null;

      const [increaseRules, workouts, slots] = await Promise.all([
        o
          .select()
          .from(increaseRule)
          .where(eq(increaseRule.phaseId, phaseId))
          .orderBy(asc(increaseRule.skillId)),
        o
          .select()
          .from(cycleWorkout)
          .where(eq(cycleWorkout.phaseId, phaseId))
          .orderBy(asc(cycleWorkout.sortOrder)),
        o
          .select()
          .from(cycleSlot)
          .where(eq(cycleSlot.phaseId, phaseId))
          .orderBy(asc(cycleSlot.cycleWeekIndex), asc(cycleSlot.sortOrder)),
      ]);

      const workoutIds = workouts.map((w) => w.id);
      const exercises = workoutIds.length
        ? await o
            .select()
            .from(cycleExercise)
            .where(inArray(cycleExercise.cycleWorkoutId, workoutIds))
            .orderBy(asc(cycleExercise.sortOrder))
        : [];
      const exerciseIds = exercises.map((e) => e.id);
      const sets = exerciseIds.length
        ? await o
            .select()
            .from(cycleSet)
            .where(inArray(cycleSet.cycleExerciseId, exerciseIds))
            .orderBy(asc(cycleSet.setIndex))
        : [];

      return {
        phase: owner,
        increaseRules,
        slots,
        workouts: workouts.map((workout) => ({
          workout,
          exercises: exercises
            .filter((e) => e.cycleWorkoutId === workout.id)
            .map((exercise) => ({
              exercise,
              sets: sets.filter((s) => s.cycleExerciseId === exercise.id),
            })),
        })),
      };
    },
  };
}
