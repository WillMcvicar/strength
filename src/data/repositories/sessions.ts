// Logged sessions (FR-9, DESIGN §4.3): the session, its exercises with their snapshots (FR-1.10),
// and their sets. At most one session is in progress (`uq_session_in_progress`, FR-9.13).
import { and, asc, desc, eq, exists, gte, inArray, lt, sql } from 'drizzle-orm';

import type { LoggedProgression } from '@/core/doubleProgression';
import type { PrSet } from '@/core/prs';
import type { ReviewSet } from '@/core/reviews';
import type { LocalDate, Session, SessionExercise, SetLog } from '@/core/types';

import type { Orm } from '../orm';
import { phase, session, sessionExercise, setLog } from '../schema';

export type SessionPatch = Partial<
  Pick<Session, 'status' | 'endedAt' | 'notes' | 'rpe' | 'totalVolumeKg' | 'updatedAt'>
>;
export type SetLogPatch = Partial<
  Pick<
    SetLog,
    | 'sessionExerciseId'
    | 'setIndex'
    | 'prescribedLoadKg'
    | 'reps'
    | 'loadKg'
    | 'timeSec'
    | 'rpe'
    | 'status'
    | 'completedAt'
    | 'isWarmup'
  >
>;
export type SessionExercisePatch = Partial<
  Pick<
    SessionExercise,
    | 'skillId'
    | 'sortOrder'
    | 'notes'
    | 'wasSubstituted'
    | 'tmSnapshotKg'
    | 'trackingType'
    | 'loadConvention'
    | 'isUnilateral'
    | 'isMainLift'
    | 'dpIncreaseKg'
  >
>;

export interface LoggedExercise {
  exercise: SessionExercise;
  sets: SetLog[];
}

/** The columns PR detection reads, joined across a set, its exercise and its session. */
const prSetColumns = {
  skillId: sessionExercise.skillId,
  sessionId: sessionExercise.sessionId,
  setLogId: setLog.id,
  trackingType: sessionExercise.trackingType,
  status: setLog.status,
  isWarmup: setLog.isWarmup,
  reps: setLog.reps,
  loadKg: setLog.loadKg,
  timeSec: setLog.timeSec,
  rpe: setLog.rpe,
  completedAt: setLog.completedAt,
};

export function sessionRepository(o: Orm) {
  return {
    async get(id: string): Promise<Session | null> {
      return (await o.query.session.findFirst({ where: eq(session.id, id) })) ?? null;
    },

    async inProgress(): Promise<Session | null> {
      return (
        (await o.query.session.findFirst({ where: eq(session.status, 'in_progress') })) ?? null
      );
    },

    async insert(row: Session): Promise<void> {
      await o.insert(session).values(row);
    },

    async update(id: string, patch: SessionPatch): Promise<void> {
      await o.update(session).set(patch).where(eq(session.id, id));
    },

    /** Its exercises and sets go with it (ON DELETE CASCADE). */
    async delete(id: string): Promise<void> {
      await o.delete(session).where(eq(session.id, id));
    },

    async insertExercise(row: SessionExercise): Promise<void> {
      await o.insert(sessionExercise).values(row);
    },

    async insertSet(row: SetLog): Promise<void> {
      await o.insert(setLog).values(row);
    },

    async getSet(id: string): Promise<SetLog | null> {
      return (await o.query.setLog.findFirst({ where: eq(setLog.id, id) })) ?? null;
    },

    async getExercise(id: string): Promise<SessionExercise | null> {
      return (
        (await o.query.sessionExercise.findFirst({ where: eq(sessionExercise.id, id) })) ?? null
      );
    },

    async updateSet(id: string, patch: SetLogPatch): Promise<void> {
      await o.update(setLog).set(patch).where(eq(setLog.id, id));
    },

    async deleteSet(id: string): Promise<void> {
      await o.delete(setLog).where(eq(setLog.id, id));
    },

    /** One exercise's sets in set order. */
    async setsOf(sessionExerciseId: string): Promise<SetLog[]> {
      return o
        .select()
        .from(setLog)
        .where(eq(setLog.sessionExerciseId, sessionExerciseId))
        .orderBy(asc(setLog.setIndex));
    },

    /**
     * Gives the exercise's sets indexes 1…n in the order given. Two passes through negative
     * indexes keep `uq_set_log` satisfied at every step.
     */
    async renumberSets(orderedIds: readonly string[]): Promise<void> {
      for (const [i, id] of orderedIds.entries()) {
        await o
          .update(setLog)
          .set({ setIndex: -(i + 1) })
          .where(eq(setLog.id, id));
      }
      for (const [i, id] of orderedIds.entries()) {
        await o
          .update(setLog)
          .set({ setIndex: i + 1 })
          .where(eq(setLog.id, id));
      }
    },

    async updateExercise(id: string, patch: SessionExercisePatch): Promise<void> {
      await o.update(sessionExercise).set(patch).where(eq(sessionExercise.id, id));
    },

    /** Its sets go with it (ON DELETE CASCADE). */
    async deleteExercise(id: string): Promise<void> {
      await o.delete(sessionExercise).where(eq(sessionExercise.id, id));
    },

    /** The session's exercises in order, each with its sets in order. */
    async exercises(sessionId: string): Promise<LoggedExercise[]> {
      const exercises = await o
        .select()
        .from(sessionExercise)
        .where(eq(sessionExercise.sessionId, sessionId))
        .orderBy(asc(sessionExercise.sortOrder));
      if (exercises.length === 0) return [];
      const sets = await o
        .select()
        .from(setLog)
        .where(
          inArray(
            setLog.sessionExerciseId,
            exercises.map((e) => e.id),
          ),
        )
        .orderBy(asc(setLog.setIndex));
      return exercises.map((exercise) => ({
        exercise,
        sets: sets.filter((s) => s.sessionExerciseId === exercise.id),
      }));
    },

    /**
     * Each skill's most recent completed top set from a completed session, shown as "Last: 100 kg
     * × 2 @ RPE 8" beside a new one (FR-9.2b, §8.2). Top sets come once a cycle, so this is last
     * cycle's.
     */
    async lastTopSetBySkill(
      skillIds: readonly string[],
    ): Promise<Map<string, Pick<SetLog, 'loadKg' | 'reps' | 'rpe'>>> {
      if (skillIds.length === 0) return new Map();
      const rows = await o
        .select({
          skillId: sessionExercise.skillId,
          loadKg: setLog.loadKg,
          reps: setLog.reps,
          rpe: setLog.rpe,
        })
        .from(setLog)
        .innerJoin(sessionExercise, eq(setLog.sessionExerciseId, sessionExercise.id))
        .innerJoin(session, eq(sessionExercise.sessionId, session.id))
        .where(
          and(
            inArray(sessionExercise.skillId, [...skillIds]),
            eq(session.status, 'completed'),
            eq(setLog.status, 'completed'),
            eq(setLog.isTopSet, true),
          ),
        )
        .orderBy(desc(setLog.completedAt));
      const last = new Map<string, Pick<SetLog, 'loadKg' | 'reps' | 'rpe'>>();
      for (const { skillId, ...set } of rows) if (!last.has(skillId)) last.set(skillId, set);
      return last;
    },

    /**
     * Each skill's most recent logged working load from a completed session (DESIGN §3.12, "no
     * working load yet"). Skills never logged with a load are left out.
     */
    async lastLoadBySkill(skillIds: readonly string[]): Promise<Map<string, number>> {
      if (skillIds.length === 0) return new Map();
      const rows = await o
        .select({ skillId: sessionExercise.skillId, loadKg: setLog.loadKg })
        .from(setLog)
        .innerJoin(sessionExercise, eq(setLog.sessionExerciseId, sessionExercise.id))
        .innerJoin(session, eq(sessionExercise.sessionId, session.id))
        .where(
          and(
            inArray(sessionExercise.skillId, [...skillIds]),
            eq(session.status, 'completed'),
            eq(setLog.status, 'completed'),
            eq(setLog.isWarmup, false),
          ),
        )
        .orderBy(desc(setLog.completedAt), desc(setLog.setIndex));
      const last = new Map<string, number>();
      for (const row of rows) {
        if (row.loadKg != null && !last.has(row.skillId)) last.set(row.skillId, row.loadKg);
      }
      return last;
    },
    /**
     * The completed sets of these skills from completed sessions, in the order they were done:
     * the history a PR replay walks (DESIGN §3.13, FR-10.5). With `from`, only sets done since.
     */
    async prSets(skillIds: readonly string[], from?: string): Promise<PrSet[]> {
      if (skillIds.length === 0) return [];
      return o
        .select(prSetColumns)
        .from(setLog)
        .innerJoin(sessionExercise, eq(setLog.sessionExerciseId, sessionExercise.id))
        .innerJoin(session, eq(sessionExercise.sessionId, session.id))
        .where(
          and(
            inArray(sessionExercise.skillId, [...skillIds]),
            eq(session.status, 'completed'),
            eq(setLog.status, 'completed'),
            from === undefined ? undefined : gte(setLog.completedAt, from),
          ),
        )
        .orderBy(
          asc(setLog.completedAt),
          asc(session.startedAt),
          asc(sessionExercise.sortOrder),
          asc(setLog.setIndex),
        );
    },

    /**
     * The sets of a cycle's finished sessions (FR-3.8), for its review's suggestions and
     * reference figures. Sessions carry their cycle as a label (D-27), so a shift never moves one.
     */
    async cycleSets(
      planId: string,
      cycleGroupId: string,
      phaseCycleIndex: number,
    ): Promise<ReviewSet[]> {
      return o
        .select({
          id: setLog.id,
          skillId: sessionExercise.skillId,
          status: setLog.status,
          isWarmup: setLog.isWarmup,
          isTopSet: setLog.isTopSet,
          isAmrap: setLog.isAmrap,
          reps: setLog.reps,
          rpe: setLog.rpe,
          loadKg: setLog.loadKg,
        })
        .from(setLog)
        .innerJoin(sessionExercise, eq(setLog.sessionExerciseId, sessionExercise.id))
        .innerJoin(session, eq(sessionExercise.sessionId, session.id))
        .where(
          and(
            eq(session.planId, planId),
            eq(session.cycleGroupId, cycleGroupId),
            eq(session.phaseCycleIndex, phaseCycleIndex),
            eq(session.status, 'completed'),
          ),
        )
        .orderBy(asc(session.startedAt), asc(sessionExercise.sortOrder), asc(setLog.setIndex));
    },

    /** A plan's sessions, oldest first: for the cycle lock (AC-17) and the Program Summary. */
    async ofPlan(planId: string): Promise<Session[]> {
      return o
        .select()
        .from(session)
        .where(eq(session.planId, planId))
        .orderBy(asc(session.startedAt), asc(session.id));
    },

    /** One session's completed sets in the order they were done, for detection on finish. */
    async prSetsOfSession(sessionId: string): Promise<PrSet[]> {
      return o
        .select(prSetColumns)
        .from(setLog)
        .innerJoin(sessionExercise, eq(setLog.sessionExerciseId, sessionExercise.id))
        .where(and(eq(sessionExercise.sessionId, sessionId), eq(setLog.status, 'completed')))
        .orderBy(asc(setLog.completedAt), asc(sessionExercise.sortOrder), asc(setLog.setIndex));
    },

    /** The day each session was logged (D-39), for dating its PRs. */
    async localDates(sessionIds: readonly string[]): Promise<Map<string, LocalDate>> {
      if (sessionIds.length === 0) return new Map();
      const rows = await o
        .select({ id: session.id, localDate: session.localDate })
        .from(session)
        .where(inArray(session.id, [...new Set(sessionIds)]));
      return new Map(rows.map((row) => [row.id, row.localDate]));
    },

    /**
     * Every finished session of a cycle exercise, oldest first, as double progression replays
     * them (§3.12, C-4). Sessions never overlap (FR-9.13), so start order is session order.
     */
    async progressionHistory(cycleExerciseId: string): Promise<LoggedProgression[]> {
      const rows = await o
        .select({
          id: sessionExercise.id,
          sessionId: session.id,
          endedAt: session.endedAt,
          phaseType: phase.type,
          wasSubstituted: sessionExercise.wasSubstituted,
        })
        .from(sessionExercise)
        .innerJoin(session, eq(sessionExercise.sessionId, session.id))
        .innerJoin(phase, eq(session.phaseId, phase.id))
        .where(
          and(
            eq(sessionExercise.cycleExerciseId, cycleExerciseId),
            eq(session.status, 'completed'),
          ),
        )
        .orderBy(asc(session.startedAt));
      if (rows.length === 0) return [];
      const sets = await o
        .select()
        .from(setLog)
        .where(
          inArray(
            setLog.sessionExerciseId,
            rows.map((r) => r.id),
          ),
        )
        .orderBy(asc(setLog.setIndex));
      return rows.map(({ id, endedAt, ...row }) => ({
        ...row,
        endedAt: endedAt ?? '',
        sets: sets.filter((s) => s.sessionExerciseId === id),
      }));
    },

    /**
     * The latest exercise of this skill with a completed working set, from a completed session
     * that started before `before`: where "Last:" comes from (FR-9.5, D-44). With
     * `cycleExerciseId`, only that workout's exercise counts.
     */
    async lastLogged(
      match: { skillId: string; cycleExerciseId?: string },
      before: string,
    ): Promise<LoggedExercise | null> {
      const [row] = await o
        .select({ exercise: sessionExercise })
        .from(sessionExercise)
        .innerJoin(session, eq(sessionExercise.sessionId, session.id))
        .where(
          and(
            eq(sessionExercise.skillId, match.skillId),
            match.cycleExerciseId === undefined
              ? undefined
              : eq(sessionExercise.cycleExerciseId, match.cycleExerciseId),
            eq(session.status, 'completed'),
            lt(session.startedAt, before),
            exists(
              o
                .select({ one: sql`1` })
                .from(setLog)
                .where(
                  and(
                    eq(setLog.sessionExerciseId, sessionExercise.id),
                    eq(setLog.status, 'completed'),
                    eq(setLog.isWarmup, false),
                  ),
                ),
            ),
          ),
        )
        .orderBy(desc(session.startedAt))
        .limit(1);
      if (!row) return null;
      return { exercise: row.exercise, sets: await this.setsOf(row.exercise.id) };
    },

    /** Completed sessions, newest first (FR-11.1). */
    async completed(): Promise<Session[]> {
      return o
        .select()
        .from(session)
        .where(eq(session.status, 'completed'))
        .orderBy(desc(session.startedAt));
    },

    /** Workouts without a plan finished on `date`, oldest first (FR-9.13, DESIGN §7.2). */
    async unplannedOn(date: LocalDate): Promise<Session[]> {
      return o
        .select()
        .from(session)
        .where(
          and(
            eq(session.status, 'completed'),
            eq(session.kind, 'ad_hoc'),
            eq(session.localDate, date),
          ),
        )
        .orderBy(asc(session.startedAt));
    },

    /**
     * The most recent completed sessions with a completed set of this skill (§7.11 exercise
     * detail). An exercise added and never done doesn't count.
     */
    async completedWithSkill(skillId: string, limit: number): Promise<Session[]> {
      return o
        .selectDistinct({ session })
        .from(session)
        .innerJoin(sessionExercise, eq(sessionExercise.sessionId, session.id))
        .innerJoin(setLog, eq(setLog.sessionExerciseId, sessionExercise.id))
        .where(
          and(
            eq(sessionExercise.skillId, skillId),
            eq(session.status, 'completed'),
            eq(setLog.status, 'completed'),
          ),
        )
        .orderBy(desc(session.startedAt))
        .limit(limit)
        .then((rows) => rows.map((r) => r.session));
    },

    /** FR-1.10, D-16: whether any session, finished or not, has a completed or failed set of it. */
    async hasLoggedSets(skillId: string): Promise<boolean> {
      const rows = await o
        .select({ id: setLog.id })
        .from(setLog)
        .innerJoin(sessionExercise, eq(setLog.sessionExerciseId, sessionExercise.id))
        .where(
          and(
            eq(sessionExercise.skillId, skillId),
            inArray(setLog.status, ['completed', 'failed']),
          ),
        )
        .limit(1);
      return rows.length > 0;
    },

    /** Skills with at least one completed set in a completed session: the PR board (FR-10.3). */
    async loggedSkillIds(): Promise<string[]> {
      const rows = await o
        .selectDistinct({ skillId: sessionExercise.skillId })
        .from(setLog)
        .innerJoin(sessionExercise, eq(setLog.sessionExerciseId, sessionExercise.id))
        .innerJoin(session, eq(sessionExercise.sessionId, session.id))
        .where(and(eq(session.status, 'completed'), eq(setLog.status, 'completed')));
      return rows.map((r) => r.skillId);
    },
  };
}
