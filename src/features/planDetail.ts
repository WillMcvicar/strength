// Plan Detail (DESIGN §7.9; FR-3.3b, FR-4.5, FR-4.13, FR-4.15, D-48): the plan's header, its
// phases, and what the schedule section acts on. The 1RMs, schedule history and End plan come from
// their own hooks (oneRms, schedule, programSummary). Reads and words; the rules live in src/core.
import {
  effectiveStatus,
  progress,
  type LocalDate,
  type PhaseType,
  type PlanProgress,
} from '@/core';
import type { Phase, PlanStatus, ReviewMode } from '@/core/types';
import type { Db } from '@/data/db';
import { repositories } from '@/data/repositories';
import { today as clockToday } from '@/services/clock';

import type { RibbonPhaseView } from './plans';
import { useLiveQuery } from './useLiveQuery';

export interface PlanDetailPhaseView {
  id: string;
  name: string;
  type: PhaseType;
  /** "Weeks 1–6 · 2-week cycle · Review every cycle", "Week 7 · Deload". */
  summary: string;
}

export interface PlanDetailView {
  planId: string;
  name: string;
  status: PlanStatus;
  /** "Active", "Draft", "Completed", "Ended", "Paused". */
  statusLabel: string;
  ribbon: RibbonPhaseView[];
  /** Null for a draft, which has no dates yet. */
  progress: Pick<
    PlanProgress,
    'currentWeek' | 'totalWeeks' | 'pctSessions' | 'adherence' | 'completed' | 'total'
  > | null;
  phases: PlanDetailPhaseView[];
  running: boolean;
  ended: boolean;
  /**
   * The first workout still to do, missed ones included: Push back and Pull forward move it and
   * every workout after it (FR-4.5). Null when none is left.
   */
  shiftFromWorkoutId: string | null;
}

export type PlanDetailScreenView =
  | { status: 'loading' }
  | { status: 'failed'; error: Error }
  | { status: 'ready'; plan: PlanDetailView | null };

export function usePlanDetail(
  planId: string,
  today: LocalDate = clockToday(),
): PlanDetailScreenView {
  const view = useLiveQuery((db) => readPlanDetail(db, planId, today), [planId, today]);
  if (view.status === 'loading' || view.status === 'failed') return view;
  return { status: 'ready', plan: view.data };
}

const STATUS_LABEL: Record<PlanStatus, string> = {
  draft: 'Draft',
  active: 'Active',
  paused: 'Paused',
  completed: 'Completed',
  abandoned: 'Ended',
};

const REVIEW_TEXT: Record<ReviewMode, string> = {
  every_cycle: 'Review every cycle',
  end_of_phase: 'Review at the end of the phase',
  none: 'No review',
};

const TYPE_TEXT: Record<PhaseType, string> = {
  training: 'Training',
  deload: 'Deload',
  taper: 'Taper',
};

const OPEN = new Set(['missed', 'today', 'upcoming']);

function phaseSummary(p: Phase, from: number, roots: ReadonlyMap<string, Phase>): string {
  const to = from + p.lengthWeeks - 1;
  const weeks = from === to ? `Week ${from}` : `Weeks ${from}–${to}`;
  if (p.type !== 'training') return `${weeks} · ${TYPE_TEXT[p.type]}`;
  const root = roots.get(p.continuesPhaseId ?? p.id) ?? p;
  return `${weeks} · ${root.cycleLengthWeeks}-week cycle · ${REVIEW_TEXT[root.reviewMode]}`;
}

export async function readPlanDetail(
  db: Db,
  planId: string,
  today: LocalDate,
): Promise<PlanDetailView | null> {
  const r = repositories(db);
  const [plan, phases, workouts, session] = await Promise.all([
    r.plans.get(planId),
    r.blueprints.phasesOfPlan(planId),
    r.plannedWorkouts.listByPlan(planId),
    r.sessions.inProgress(),
  ]);
  if (!plan) return null;
  const ordered = [...phases].sort((a, b) => a.sortOrder - b.sortOrder);
  const roots = new Map(ordered.map((p) => [p.id, p]));
  let week = 1;
  const views: PlanDetailPhaseView[] = [];
  for (const p of ordered) {
    views.push({ id: p.id, name: p.name, type: p.type, summary: phaseSummary(p, week, roots) });
    week += p.lengthWeeks;
  }
  const inProgress = new Set(session?.plannedWorkoutId ? [session.plannedWorkoutId] : []);
  const running = plan.status === 'active' || plan.status === 'paused';
  const shiftFrom = running
    ? ([...workouts]
        .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate))
        .find((w) => OPEN.has(effectiveStatus(w, today, plan, inProgress.has(w.id))))?.id ?? null)
    : null;
  return {
    planId,
    name: plan.name,
    status: plan.status,
    statusLabel: STATUS_LABEL[plan.status],
    ribbon: ordered.map((p) => ({ name: p.name, type: p.type, weeks: p.lengthWeeks })),
    progress:
      plan.status === 'draft' || workouts.length === 0
        ? null
        : progress(phases, workouts, today, plan, inProgress),
    phases: views,
    running,
    ended: plan.status === 'completed' || plan.status === 'abandoned',
    shiftFromWorkoutId: shiftFrom,
  };
}
