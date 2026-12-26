// Record a confirmed setup estimate (FR-3.3a step 5, DESIGN §8.1). One exclusive transaction.
//
// The user confirms or edits the number the test set produced, so what is stored is their answer,
// not the raw estimate; the source still says where it came from. The draft's `plan_skill` row is
// updated too, so Plan setup shows the confirmed value and `startPlan` writes no second row (C-13).
//
// The test set itself is saved as a finished ad-hoc session, "1RM estimate". It belongs to no plan,
// so it neither locks the draft's 1RMs (FR-3.3b) nor goes when the draft does (§8.1), and it
// counts for PRs like any other logged set (FR-10).
import { sessionTotals, validateEstimateSet, type SessionExercise, type SetLog } from '@/core';
import type { Db } from '@/data/db';
import { repositories, type Repositories } from '@/data/repositories';

import { exclusive, type ServiceContext, type ServiceResult } from './context';
import { recordSessionPrs } from './personalRecords';
import { reconcileTx } from './reconcile';

export interface RecordEstimatedOneRmInput {
  planId: string;
  skillId: string;
  /** The value the user confirmed, which may differ from the raw estimate. */
  oneRmKg: number;
  /** The set the estimate came from. */
  set: { loadKg: number; reps: number; rpe: number };
}

export type RecordEstimatedOneRmError =
  'not_found' | 'not_draft' | 'bad_one_rm' | 'bad_set' | 'not_in_plan';

export type RecordEstimatedOneRmResult = ServiceResult<RecordEstimatedOneRmError>;

export function recordEstimatedOneRm(
  db: Db,
  input: RecordEstimatedOneRmInput,
  ctx: ServiceContext,
): Promise<RecordEstimatedOneRmResult> {
  return exclusive(db, async (tx) => {
    if (!(input.oneRmKg > 0)) return { ok: false, reason: 'bad_one_rm' };

    const r = repositories(tx);
    const settings = await r.settings.get();
    const increment =
      settings.unit === 'kg' ? settings.weightIncrementKg : settings.weightIncrementLb;
    if (!validateEstimateSet({ ...input.set, unit: settings.unit, increment }).ok) {
      return { ok: false, reason: 'bad_set' };
    }
    const plan = await r.plans.get(input.planId);
    if (!plan) return { ok: false, reason: 'not_found' };
    // FR-3.3b: 1RMs are editable until the plan's first session is logged. Setup runs on a draft.
    if (plan.status !== 'draft') return { ok: false, reason: 'not_draft' };

    const planSkill = (await r.plans.skills(plan.id)).find((ps) => ps.skillId === input.skillId);
    if (!planSkill) return { ok: false, reason: 'not_in_plan' };

    const estimateSessionId = await insertTestSet(r, input, ctx);
    await r.oneRepMax.insert({
      id: ctx.newId(),
      skillId: input.skillId,
      oneRmKg: input.oneRmKg,
      source: 'setup_estimate',
      planId: plan.id,
      effectiveFromWeekIndex: 1,
      cycleReviewId: null,
      estimateSessionId,
      note: null,
      setAt: ctx.now,
    });
    await r.plans.updateSkill(planSkill.id, { startingOneRmKg: input.oneRmKg });
    await reconcileTx(r, ctx);
    return { ok: true };
  });
}

/** FR-3.3a step 5: the test set as a finished session of its own. Returns the session's id. */
async function insertTestSet(
  r: Repositories,
  { skillId, set }: RecordEstimatedOneRmInput,
  ctx: ServiceContext,
): Promise<string> {
  const skill = (await r.skills.get(skillId))!; // a plan skill always has its skill (§4.3)
  const sessionId = ctx.newId();
  const exercise: SessionExercise = {
    id: ctx.newId(),
    sessionId,
    skillId,
    cycleExerciseId: null,
    sortOrder: 1,
    supersetGroup: null,
    restSec: null,
    notes: null,
    wasSubstituted: false,
    wasAdded: true,
    tmSnapshotKg: null,
    trackingType: skill.trackingType,
    loadConvention: skill.loadConvention,
    isUnilateral: skill.isUnilateral,
    isMainLift: skill.isMainLift,
    dpIncreaseKg: null,
  };
  const log: SetLog = {
    id: ctx.newId(),
    sessionExerciseId: exercise.id,
    setIndex: 1,
    isWarmup: false,
    isAmrap: false,
    isTopSet: false,
    prescribedRepsMin: null,
    prescribedRepsMax: null,
    prescribedLoadKg: null,
    prescribedTimeSec: null,
    targetRpeMin: null,
    targetRpeMax: null,
    reps: set.reps,
    loadKg: set.loadKg,
    timeSec: null,
    rpe: set.rpe,
    status: 'completed',
    completedAt: ctx.now,
  };
  await r.sessions.insert({
    id: sessionId,
    planId: null,
    plannedWorkoutId: null,
    phaseId: null,
    cycleGroupId: null,
    phaseCycleIndex: null,
    name: '1RM estimate',
    kind: 'one_rm_estimate',
    localDate: ctx.today,
    startedAt: ctx.now,
    endedAt: ctx.now,
    status: 'completed',
    notes: null,
    rpe: null,
    totalVolumeKg: sessionTotals([{ exercise, sets: [log] }]).volumeKg,
    updatedAt: ctx.now,
  });
  await r.sessions.insertExercise(exercise);
  await r.sessions.insertSet(log);
  await recordSessionPrs(r, sessionId, ctx);
  return sessionId;
}
