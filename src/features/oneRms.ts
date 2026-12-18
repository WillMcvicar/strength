// 1RMs and training maxes outside the review (FR-3.4, FR-3.11, DESIGN §7.9, §7.13): the plan's
// "1RM & training max" section with its cycle lock (AC-17), and updating a 1RM between plans
// (AC-20). The lock rule is core's `oneRmLock`; this reads and words it.
import { useCallback, useState } from 'react';

import {
  incrementFor,
  oneRmForCycle,
  oneRmLock,
  progress,
  tmKg,
  weekPosition,
  type LocalDate,
  type OneRmLock,
  type Unit,
} from '@/core';
import type { Db } from '@/data/db';
import { repositories } from '@/data/repositories';
import { today as clockToday } from '@/services/clock';
import { updateOneRm, type UpdateOneRmError } from '@/services/updateOneRm';

import { useDb } from './database';
import type { Outcome } from './schedule';
import { serviceContext } from './serviceContext';
import { useLiveQuery } from './useLiveQuery';

export interface PlanOneRmView {
  skillId: string;
  name: string;
  /** Null for a lift added after the start that has no 1RM yet (D-48). */
  oneRmKg: number | null;
  tmKg: number | null;
  /** The lift's TM %, its own or the plan's. */
  tmPercent: number;
  /** Before the first session any lift can change (FR-3.3b); after it, only one with no 1RM. */
  editable: boolean;
  /** The lift's weight increment in the display unit, the editor's step. */
  increment: number;
}

export interface PlanOneRmsView {
  unit: Unit;
  lock: OneRmLock;
  /** AC-17: why the values can't be edited here. */
  note: string;
  skills: PlanOneRmView[];
}

type Loaded<T> = { status: 'loading' } | { status: 'failed'; error: Error } | T;

const LOCK_NOTES: Record<OneRmLock, string> = {
  this_cycle:
    'Locked until the end of this cycle. You’ll be able to update it in the Cycle Review.',
  reviews_only: 'These change when you confirm them in a Cycle Review.',
  open: 'You can change these until you log your first workout, then at each Cycle Review.',
};

/** The current cycle's 1RM and TM per skill, read-only (§7.9 section 3). */
export function usePlanOneRms(
  planId: string,
  today: LocalDate = clockToday(),
): Loaded<{ status: 'ready'; oneRms: PlanOneRmsView | null }> {
  const view = useLiveQuery((db) => readPlanOneRms(db, planId, today), [planId, today]);
  if (view.status === 'loading' || view.status === 'failed') return view;
  return { status: 'ready', oneRms: view.data };
}

export async function readPlanOneRms(
  db: Db,
  planId: string,
  today: LocalDate,
): Promise<PlanOneRmsView | null> {
  const r = repositories(db);
  const [plan, settings, phases, workouts, planSkills, history, sessions] = await Promise.all([
    r.plans.get(planId),
    r.settings.get(),
    r.blueprints.phasesOfPlan(planId),
    r.plannedWorkouts.listByPlan(planId),
    r.plans.skills(planId),
    r.oneRepMax.listByPlan(planId),
    r.sessions.ofPlan(planId),
  ]);
  if (!plan || plan.status === 'draft' || phases.length === 0) return null;
  const position = weekPosition(phases, progress(phases, workouts, today, plan).currentWeek);
  const skillsById = new Map(
    (await r.skills.getMany(planSkills.map((s) => s.skillId))).map((s) => [s.id, s]),
  );
  const running = plan.status === 'active' || plan.status === 'paused';
  const lock = oneRmLock(sessions, {
    cycleGroupId: position.cycleGroupId,
    phaseCycleIndex: position.phaseCycleIndex,
  });
  const skills: PlanOneRmView[] = [];
  for (const ps of planSkills) {
    const rows = history.filter((h) => h.skillId === ps.skillId);
    const oneRmKg = oneRmForCycle(rows, ps.startingOneRmKg, position.weekIndex);
    const tmPercent = ps.tmPercent ?? plan.defaultTmPercent;
    const skill = skillsById.get(ps.skillId);
    skills.push({
      skillId: ps.skillId,
      name: skill?.name ?? 'Unknown exercise',
      oneRmKg,
      tmKg: oneRmKg === null ? null : tmKg(oneRmKg, tmPercent),
      tmPercent,
      editable: running && (lock === 'open' || (oneRmKg === null && rows.length === 0)),
      increment: incrementFor(skill ?? {}, settings, settings.unit),
    });
  }
  return {
    unit: settings.unit,
    lock,
    note: LOCK_NOTES[lock],
    skills: skills.sort((a, b) => a.name.localeCompare(b.name)),
  };
}

// ── Updating a 1RM between plans (FR-3.11, AC-20) ────────────────────────────────────────────

const UPDATE_MESSAGES: Record<UpdateOneRmError, string> = {
  not_found: 'This exercise no longer exists.',
  plan_running: 'While a plan is running, 1RMs change in its Cycle Reviews.',
  bad_value: 'Enter a 1RM above zero.',
};

export function useUpdateOneRm(): {
  update: (skillId: string, oneRmKg: number, note: string | null) => Promise<Outcome>;
  busy: boolean;
} {
  const db = useDb();
  const [busy, setBusy] = useState(false);
  const update = useCallback(
    async (skillId: string, oneRmKg: number, note: string | null): Promise<Outcome> => {
      setBusy(true);
      try {
        const result = await updateOneRm(db, { skillId, oneRmKg, note }, serviceContext());
        return result.ok ? { ok: true } : { ok: false, message: UPDATE_MESSAGES[result.reason] };
      } finally {
        setBusy(false);
      }
    },
    [db],
  );
  return { update, busy };
}
