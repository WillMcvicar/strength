// The generated schedule (FR-4.2). "Missed" is derived, never stored (DESIGN §3.7).
import { and, asc, eq, gte, inArray, lte, sql } from 'drizzle-orm';

import type { LocalDate, PlannedWorkout } from '@/core/types';

import type { Orm } from '../orm';
import { cycleWorkout, plannedWorkout } from '../schema';

export type PlannedWorkoutPatch = Partial<
  Pick<
    PlannedWorkout,
    | 'scheduledDate'
    | 'weekIndex'
    | 'phaseId'
    | 'status'
    | 'sessionId'
    | 'skippedAt'
    | 'cycleWorkoutId'
  >
>;

/**
 * Schedule order (DESIGN §3.8): date, plan week, then the workout's place in its cycle, so two
 * workouts on one day (D-4) always come in the same order. Core's `scheduleOrder` matches it.
 */
const inScheduleOrder = [
  asc(plannedWorkout.scheduledDate),
  asc(plannedWorkout.weekIndex),
  asc(
    sql`(select ${cycleWorkout.sortOrder} from ${cycleWorkout} where ${cycleWorkout.id} = ${plannedWorkout.cycleWorkoutId})`,
  ),
  asc(plannedWorkout.id),
] as const;

export function plannedWorkoutRepository(o: Orm) {
  return {
    async get(id: string): Promise<PlannedWorkout | null> {
      return (await o.query.plannedWorkout.findFirst({ where: eq(plannedWorkout.id, id) })) ?? null;
    },

    async insertMany(rows: readonly PlannedWorkout[]): Promise<void> {
      for (const row of rows) await o.insert(plannedWorkout).values(row);
    },

    async listByPlan(planId: string): Promise<PlannedWorkout[]> {
      return o
        .select()
        .from(plannedWorkout)
        .where(eq(plannedWorkout.planId, planId))
        .orderBy(...inScheduleOrder);
    },

    /** Inclusive on both ends; uses idx_pw_date. */
    async listBetween(planId: string, from: LocalDate, to: LocalDate): Promise<PlannedWorkout[]> {
      return o
        .select()
        .from(plannedWorkout)
        .where(
          and(
            eq(plannedWorkout.planId, planId),
            gte(plannedWorkout.scheduledDate, from),
            lte(plannedWorkout.scheduledDate, to),
          ),
        )
        .orderBy(...inScheduleOrder);
    },

    /** One cycle of a cycle group (D-14); uses idx_pw_cycle. */
    async listByCycle(
      planId: string,
      cycleGroupId: string,
      phaseCycleIndex: number,
    ): Promise<PlannedWorkout[]> {
      return o
        .select()
        .from(plannedWorkout)
        .where(
          and(
            eq(plannedWorkout.planId, planId),
            eq(plannedWorkout.cycleGroupId, cycleGroupId),
            eq(plannedWorkout.phaseCycleIndex, phaseCycleIndex),
          ),
        )
        .orderBy(...inScheduleOrder);
    },

    async update(id: string, patch: PlannedWorkoutPatch): Promise<void> {
      await o.update(plannedWorkout).set(patch).where(eq(plannedWorkout.id, id));
    },

    /** Open workouts a blueprint edit removes (C-5); sessions keep theirs, unlinked. */
    async deleteMany(ids: readonly string[]): Promise<void> {
      if (ids.length === 0) return;
      await o.delete(plannedWorkout).where(inArray(plannedWorkout.id, [...ids]));
    },
  };
}
