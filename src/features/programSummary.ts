// The end of a plan (FR-3.9, FR-4.15, DESIGN §7.8, §7.9): the Program Summary after the Final
// Review or after ending a plan early, and the End plan sheet's facts and action.
import { useCallback, useState } from 'react';

import {
  effectiveStatus,
  oneRmForCycle,
  progress,
  reviewOrder,
  type LocalDate,
  type Unit,
} from '@/core';
import type { Db } from '@/data/db';
import { repositories } from '@/data/repositories';
import { today as clockToday } from '@/services/clock';
import { endPlan, type EndPlanError } from '@/services/endPlan';

import { useDb } from './database';
import { windowPrs, type PrView } from './prs';
import { syncWorkoutReminder } from './reminder';
import type { Outcome } from './schedule';
import { serviceContext } from './serviceContext';
import { useLiveQuery } from './useLiveQuery';

type Loaded<T> = { status: 'loading' } | { status: 'failed'; error: Error } | T;

export interface ProgramOneRmView {
  skillId: string;
  name: string;
  startKg: number | null;
  endKg: number | null;
}

export interface ProgramSummaryView {
  planId: string;
  name: string;
  /** "Program complete", or "Plan ended" for one ended early (D-24). */
  title: string;
  /** "34 of 39 sessions": workouts after an early end don't count (§3.7). */
  sessions: string;
  adherence: number | null;
  prs: PrView[];
  /** The per-skill 1RM start → end table (§7.8). */
  oneRms: ProgramOneRmView[];
  unit: Unit;
}

export function useProgramSummary(
  planId: string,
  today: LocalDate = clockToday(),
): Loaded<{ status: 'ready'; summary: ProgramSummaryView | null }> {
  const view = useLiveQuery((db) => readProgramSummary(db, planId, today), [planId, today]);
  if (view.status === 'loading' || view.status === 'failed') return view;
  return { status: 'ready', summary: view.data };
}

/** Null for a plan that is still running, or no longer exists. */
export async function readProgramSummary(
  db: Db,
  planId: string,
  today: LocalDate,
): Promise<ProgramSummaryView | null> {
  const r = repositories(db);
  const [plan, settings, phases, workouts, planSkills, history] = await Promise.all([
    r.plans.get(planId),
    r.settings.get(),
    r.blueprints.phasesOfPlan(planId),
    r.plannedWorkouts.listByPlan(planId),
    r.plans.skills(planId),
    r.oneRepMax.listByPlan(planId),
  ]);
  if (!plan || (plan.status !== 'completed' && plan.status !== 'abandoned')) return null;

  const counted = workouts.filter((w) => effectiveStatus(w, today, plan, false) !== 'not_done');
  const done = counted.filter((w) => w.status === 'completed');
  const names = new Map(
    (await r.skills.getMany(planSkills.map((s) => s.skillId))).map((s) => [s.id, s.name]),
  );
  const prs = await windowPrs(
    r,
    done.flatMap((w) => (w.sessionId ? [w.sessionId] : [])),
  );
  return {
    planId,
    name: plan.name,
    title: plan.status === 'completed' ? 'Program complete' : 'Plan ended',
    sessions: `${done.length} of ${counted.length} sessions`,
    adherence: progress(phases, workouts, today, plan).adherence,
    prs,
    oneRms: planSkills
      .map((ps) => ({
        skillId: ps.skillId,
        name: names.get(ps.skillId) ?? 'Unknown exercise',
        startKg: ps.startingOneRmKg,
        // Every confirmed value, the Final Review's included, which applies after the last week.
        endKg: oneRmForCycle(
          history.filter((h) => h.skillId === ps.skillId),
          ps.startingOneRmKg,
          Number.MAX_SAFE_INTEGER,
        ),
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    unit: settings.unit,
  };
}

// ── Ending a plan early (FR-4.15, D-24, §7.9) ─────────────────────────────────────────────────

export interface PlanEndingView {
  planId: string;
  name: string;
  /** Only a running plan can be ended. */
  running: boolean;
  /** The oldest pending review: the sheet offers "Review now" first (AC-68). */
  pendingReviewId: string | null;
  /** One of its workouts is in progress, so it can't end yet (§8.6). */
  sessionInProgress: boolean;
}

export function usePlanEnding(
  planId: string,
): Loaded<{ status: 'ready'; plan: PlanEndingView | null }> {
  const view = useLiveQuery((db) => readPlanEnding(db, planId), [planId]);
  if (view.status === 'loading' || view.status === 'failed') return view;
  return { status: 'ready', plan: view.data };
}

export async function readPlanEnding(db: Db, planId: string): Promise<PlanEndingView | null> {
  const r = repositories(db);
  const [plan, reviews, workouts, inProgress] = await Promise.all([
    r.plans.get(planId),
    r.reviews.listByPlan(planId),
    r.plannedWorkouts.listByPlan(planId),
    r.sessions.inProgress(),
  ]);
  if (!plan) return null;
  return {
    planId,
    name: plan.name,
    running: plan.status === 'active' || plan.status === 'paused',
    pendingReviewId: reviewOrder(reviews, workouts)[0]?.id ?? null,
    sessionInProgress: inProgress?.planId === planId,
  };
}

export const END_MESSAGES: Record<EndPlanError, string> = {
  not_found: 'This plan no longer exists.',
  not_current: 'This plan has already ended.',
  session_in_progress: 'Finish or discard the workout in progress first.',
};

export function useEndPlan(): { end: (planId: string) => Promise<Outcome>; busy: boolean } {
  const db = useDb();
  const [busy, setBusy] = useState(false);
  const end = useCallback(
    async (planId: string): Promise<Outcome> => {
      setBusy(true);
      try {
        const result = await endPlan(db, { planId }, serviceContext());
        if (!result.ok) return { ok: false, message: END_MESSAGES[result.reason] };
        // The ended plan's reminder is cancelled; it is retried at the next reconcile if this fails.
        syncWorkoutReminder(db).catch(() => null);
        return { ok: true };
      } finally {
        setBusy(false);
      }
    },
    [db],
  );
  return { end, busy };
}
