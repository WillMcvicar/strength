// 1RMs and training maxes outside the review (FR-3.4, FR-3.11, DESIGN §7.9, §7.13): the plan's
// "1RM & training max" section with its cycle lock (AC-17), and updating a 1RM between plans
// (AC-20). The lock rule is core's `oneRmLock`; this reads and words it.
import { useCallback, useState } from 'react';

import {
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
  oneRmKg: number;
  tmKg: number;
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
  open: 'These change when you confirm them in a Cycle Review.',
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
  const names = new Map(
    (await r.skills.getMany(planSkills.map((s) => s.skillId))).map((s) => [s.id, s.name]),
  );
  const lock = oneRmLock(sessions, {
    cycleGroupId: position.cycleGroupId,
    phaseCycleIndex: position.phaseCycleIndex,
  });
  const skills: PlanOneRmView[] = [];
  for (const ps of planSkills) {
    const rows = history.filter((h) => h.skillId === ps.skillId);
    const oneRmKg = oneRmForCycle(rows, ps.startingOneRmKg, position.weekIndex);
    if (oneRmKg === null) continue;
    skills.push({
      skillId: ps.skillId,
      name: names.get(ps.skillId) ?? 'Unknown exercise',
      oneRmKg,
      tmKg: tmKg(oneRmKg, ps.tmPercent ?? plan.defaultTmPercent),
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
