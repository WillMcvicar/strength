// Edit a plan's blueprint from the builder (DESIGN §7.10, §4.4 `editBlueprint`; FR-1.7,
// FR-2.4–2.7, FR-2.9, FR-2.12, FR-2.15, FR-3.3b, FR-3.5, C-5, D-20, D-23, D-48). The builder
// autosaves, so every change is its own transaction.
//
// A draft can change anything. Once a plan starts (FR-2.9), workouts, exercises and sets still
// change freely, since a session reads them when it starts, and slot changes follow C-5. Its
// length, cycles, review mode and deloads are fixed (they move dates: v1.1), and its TM % and
// rules lock at its first session (FR-3.3b). A finished plan can't change.
import {
  checkRule,
  checkSets,
  defaultSets,
  deloadSourcePhaseId,
  linkSuperset,
  moveExercise,
  planDeloadLength,
  planGroupLength,
  slotsBeyondCycle,
  unlinkSuperset,
  type RuleInput,
  type SetInput,
  type SetRejection,
} from '@/core/builder';
import { generateDeload } from '@/core/deload';
import type { CycleExercise, CycleSlot, Phase, Plan, ReviewMode } from '@/core/types';
import type { Db } from '@/data/db';
import { repositories, type Repositories } from '@/data/repositories';
import type { PhasePatch } from '@/data/repositories/blueprints';
import type { PlanPatch } from '@/data/repositories/plans';

import {
  afterContentChange,
  blueprintPhase,
  ownExercise,
  ownSlot,
  ownWorkout,
  rulesOpen,
} from './blueprintAccess';
import { addSlots, planRemoveSlots, planSwitchSlot } from './blueprintSchedule';
import { exclusive, type ServiceContext, type ServiceResult } from './context';
import { reconcileTx } from './reconcile';

export type BlueprintEdit =
  | { kind: 'plan'; name?: string; description?: string; tmPercent?: number }
  | {
      kind: 'phase';
      phaseId: string;
      name?: string;
      trainingWeeks?: number;
      cycleLengthWeeks?: number;
      reviewMode?: Extract<ReviewMode, 'every_cycle' | 'none'>;
      rule?: RuleInput;
    }
  | {
      kind: 'deload';
      phaseId: string;
      lengthWeeks?: number;
      volumeFactor?: number;
      loadFactor?: number;
      rpeCap?: number;
    }
  | { kind: 'lift_rule'; phaseId: string; skillId: string; rule: RuleInput | null }
  | { kind: 'add_workout'; phaseId: string; name: string }
  | { kind: 'rename_workout'; workoutId: string; name: string }
  | { kind: 'delete_workout'; workoutId: string }
  | { kind: 'add_exercise'; workoutId: string; skillId: string }
  | { kind: 'remove_exercise'; exerciseId: string }
  | { kind: 'move_exercise'; exerciseId: string; direction: -1 | 1 }
  | { kind: 'link_superset'; exerciseIds: string[] }
  | { kind: 'unlink_superset'; exerciseId: string }
  | { kind: 'exercise'; exerciseId: string; restSec?: number | null; notes?: string | null }
  | { kind: 'sets'; exerciseId: string; sets: SetInput[] }
  | {
      kind: 'add_slot';
      phaseId: string;
      cycleWeekIndex: number;
      weekday: number;
      workoutId: string;
    }
  | { kind: 'remove_slot'; slotId: string }
  | { kind: 'slot_workout'; slotId: string; workoutId: string }
  | { kind: 'slot_weekday'; slotId: string; weekday: number }
  | { kind: 'copy_week'; phaseId: string; from: number; to: number };

export type EditBlueprintError =
  | 'not_found'
  | 'plan_ended'
  | 'not_draft'
  | 'rules_locked'
  | 'session_in_progress'
  | 'bad_value'
  | 'too_short'
  | 'too_long'
  | 'skill_not_found'
  | Exclude<SetRejection, 'no_working_sets'>
  | 'no_working_sets';

export type EditBlueprintResult = ServiceResult<EditBlueprintError, { createdId: string | null }>;

type Outcome = EditBlueprintResult & { scheduleChanged?: boolean };

const fail = (reason: EditBlueprintError): Outcome => ({ ok: false, reason });
const done = (createdId: string | null = null, scheduleChanged = false): Outcome => ({
  ok: true,
  createdId,
  scheduleChanged,
});

/** The longest rest the builder offers between sets. */
const MAX_REST_SEC = 900;

export function editBlueprint(
  db: Db,
  input: { planId: string; edit: BlueprintEdit },
  ctx: ServiceContext,
): Promise<EditBlueprintResult> {
  return exclusive(db, async (tx) => {
    const r = repositories(tx);
    const plan = await r.plans.get(input.planId);
    if (!plan) return fail('not_found');
    if (plan.status === 'completed' || plan.status === 'abandoned') return fail('plan_ended');

    const { scheduleChanged, ...result } = await apply(r, plan, input.edit, ctx);
    if (!result.ok) return result;
    await r.plans.update(plan.id, { updatedAt: ctx.now });
    // C-5: a running plan's schedule changed, so its reviews and status follow (§2.5).
    if (scheduleChanged) await reconcileTx(r, ctx);
    return result;
  });
}

async function apply(r: Repositories, plan: Plan, edit: BlueprintEdit, ctx: ServiceContext) {
  switch (edit.kind) {
    case 'plan':
      return editPlan(r, plan, edit);
    case 'phase':
      return editPhase(r, plan, edit);
    case 'deload':
      return editDeload(r, plan, edit, ctx);
    case 'lift_rule':
      return editLiftRule(r, plan, edit, ctx);
    case 'add_workout':
    case 'rename_workout':
    case 'delete_workout':
      return editWorkout(r, plan, edit, ctx);
    case 'add_exercise':
    case 'remove_exercise':
    case 'exercise':
    case 'sets':
      return editExercise(r, plan, edit, ctx);
    case 'move_exercise':
    case 'link_superset':
    case 'unlink_superset':
      return editOrder(r, plan, edit, ctx);
    case 'add_slot':
    case 'remove_slot':
    case 'slot_workout':
    case 'slot_weekday':
    case 'copy_week':
      return editSchedule(r, plan, edit, ctx);
  }
}

const isName = (name: string) => name.trim().length > 0;
const started = (plan: Plan) => plan.status !== 'draft';

// ───────────── Plan and phase settings ─────────────

async function editPlan(
  r: Repositories,
  plan: Plan,
  edit: Extract<BlueprintEdit, { kind: 'plan' }>,
): Promise<Outcome> {
  const patch: PlanPatch = {};
  if (edit.name !== undefined) {
    if (!isName(edit.name)) return fail('bad_value');
    patch.name = edit.name.trim();
  }
  if (edit.description !== undefined) patch.description = edit.description.trim();
  if (edit.tmPercent !== undefined) {
    // FR-3.2: TM % is usually 85–90%; the builder allows 50–100%.
    if (!(edit.tmPercent >= 0.5 && edit.tmPercent <= 1)) return fail('bad_value');
    if (!(await rulesOpen(r, plan))) return fail('rules_locked');
    patch.defaultTmPercent = edit.tmPercent;
  }
  await r.plans.update(plan.id, patch);
  return done();
}

const ruleFields = (rule: RuleInput): PhasePatch => ({
  defaultIncreaseType: rule.type,
  defaultIncreaseValue: rule.value,
  defaultIncreaseValueLb: rule.valueLb,
  fallbackIncreaseType: rule.fallbackType,
  fallbackIncreaseValue: rule.fallbackValue,
  fallbackIncreaseValueLb: rule.fallbackValueLb,
});

/** A training phase in the builder: its original part, whose fields its continuations share. */
async function editPhase(
  r: Repositories,
  plan: Plan,
  edit: Extract<BlueprintEdit, { kind: 'phase' }>,
): Promise<Outcome> {
  const owned = await blueprintPhase(r, plan, edit.phaseId);
  if (!owned || owned.phase.type !== 'training') return fail('not_found');
  const { phases, phase } = owned;

  const structural =
    edit.trainingWeeks !== undefined ||
    edit.cycleLengthWeeks !== undefined ||
    edit.reviewMode !== undefined;
  if (structural && started(plan)) return fail('not_draft');
  if (edit.name !== undefined && !isName(edit.name)) return fail('bad_value');
  const cycle = edit.cycleLengthWeeks;
  if (cycle !== undefined && !(Number.isInteger(cycle) && cycle >= 1 && cycle <= 8)) {
    return fail('bad_value');
  }
  if (edit.reviewMode !== undefined && !['every_cycle', 'none'].includes(edit.reviewMode)) {
    return fail('bad_value');
  }
  if (edit.rule !== undefined) {
    if (!checkRule(edit.rule)) return fail('bad_value');
    if (!(await rulesOpen(r, plan))) return fail('rules_locked');
  }
  const lengths =
    edit.trainingWeeks === undefined ? null : planGroupLength(phases, phase.id, edit.trainingWeeks);
  if (lengths && !lengths.ok) {
    return fail(lengths.reason === 'not_found' ? 'bad_value' : lengths.reason);
  }

  // Continuations read these from their original (§4.4); their copies are kept the same.
  const patch: PhasePatch = {
    ...(edit.name !== undefined ? { name: edit.name.trim() } : {}),
    ...(cycle !== undefined ? { cycleLengthWeeks: cycle } : {}),
    ...(edit.reviewMode !== undefined ? { reviewMode: edit.reviewMode } : {}),
    ...(edit.rule !== undefined ? ruleFields(edit.rule) : {}),
  };
  if (Object.keys(patch).length > 0) {
    for (const p of phases.filter((q) => q.id === phase.id || q.continuesPhaseId === phase.id)) {
      await r.blueprints.updatePhase(p.id, patch);
    }
  }
  for (const { id, patch: length } of lengths?.updates ?? []) {
    await r.blueprints.updatePhase(id, length);
  }
  if (cycle !== undefined) {
    const slots = await r.blueprints.slotsOfPlan(plan.id);
    for (const id of slotsBeyondCycle(slots, phase.id, cycle)) await r.blueprints.deleteSlot(id);
  }
  return done();
}

const inRange = (n: number | undefined, min: number, max: number) =>
  n === undefined || (n >= min && n <= max);

/** A deload's settings, draft only (D-23). Volume and RPE cap rebuild its workouts (D-48). */
async function editDeload(
  r: Repositories,
  plan: Plan,
  edit: Extract<BlueprintEdit, { kind: 'deload' }>,
  ctx: ServiceContext,
): Promise<Outcome> {
  const owned = await blueprintPhase(r, plan, edit.phaseId);
  if (!owned || owned.phase.type !== 'deload') return fail('not_found');
  if (started(plan)) return fail('not_draft');
  const { phases, phase } = owned;

  if (
    !inRange(edit.volumeFactor, 0.1, 1) ||
    !inRange(edit.loadFactor, 0.5, 1) ||
    !inRange(edit.rpeCap, 6, 10) ||
    (edit.rpeCap !== undefined && !Number.isInteger(edit.rpeCap * 2))
  ) {
    return fail('bad_value');
  }
  const length =
    edit.lengthWeeks === undefined ? null : planDeloadLength(phases, phase.id, edit.lengthWeeks);
  if (length && !length.ok)
    return fail(length.reason === 'not_found' ? 'bad_value' : length.reason);

  const factors = {
    volumeFactor: edit.volumeFactor ?? phase.volumeFactor!,
    rpeCap: edit.rpeCap ?? phase.rpeCap!,
  };
  await r.blueprints.updatePhase(phase.id, {
    ...(edit.lengthWeeks !== undefined ? { lengthWeeks: edit.lengthWeeks } : {}),
    ...(edit.loadFactor !== undefined ? { loadFactor: edit.loadFactor } : {}),
    ...factors,
  });

  const sourceId = deloadSourcePhaseId(phases, phase.id);
  if (factors.volumeFactor === phase.volumeFactor && factors.rpeCap === phase.rpeCap) return done();
  if (!sourceId) return done();
  // FR-2.12: the deload is generated again from the training week, replacing its workouts.
  const own = await r.blueprints.loadBlueprint(phase.id);
  for (const w of own!.workouts) await r.blueprints.deleteWorkout(w.workout.id);
  const source = (await r.blueprints.loadBlueprint(sourceId))!;
  const content = generateDeload(
    {
      workouts: source.workouts.map((w) => w.workout),
      slots: source.slots,
      exercises: source.workouts.flatMap((w) => w.exercises.map((e) => e.exercise)),
      sets: source.workouts.flatMap((w) => w.exercises.flatMap((e) => e.sets)),
    },
    phase.id,
    factors,
    ctx.newId,
  );
  for (const w of content.workouts) await r.blueprints.insertWorkout(w);
  for (const s of content.slots) await r.blueprints.insertSlot(s);
  for (const e of content.exercises) await r.blueprints.insertExercise(e);
  for (const s of content.sets) await r.blueprints.insertSet(s);
  return done();
}

/** FR-3.5: one lift's own rule, or back to the phase's when `rule` is null (D-48). */
async function editLiftRule(
  r: Repositories,
  plan: Plan,
  edit: Extract<BlueprintEdit, { kind: 'lift_rule' }>,
  ctx: ServiceContext,
): Promise<Outcome> {
  const owned = await blueprintPhase(r, plan, edit.phaseId);
  if (!owned || owned.phase.type !== 'training') return fail('not_found');
  if (!(await r.skills.get(edit.skillId))) return fail('skill_not_found');
  if (edit.rule !== null && !checkRule(edit.rule)) return fail('bad_value');
  if (!(await rulesOpen(r, plan))) return fail('rules_locked');

  const existing = await r.blueprints.increaseRule(edit.phaseId, edit.skillId);
  if (edit.rule === null) {
    if (existing) await r.blueprints.deleteIncreaseRule(existing.id);
    return done();
  }
  const fields = {
    increaseType: edit.rule.type,
    increaseValue: edit.rule.value,
    increaseValueLb: edit.rule.valueLb,
    fallbackType: edit.rule.fallbackType,
    fallbackValue: edit.rule.fallbackValue,
    fallbackValueLb: edit.rule.fallbackValueLb,
  };
  if (existing) await r.blueprints.updateIncreaseRule(existing.id, fields);
  else {
    await r.blueprints.insertIncreaseRule({
      id: ctx.newId(),
      phaseId: edit.phaseId,
      skillId: edit.skillId,
      ...fields,
    });
  }
  return done();
}

// ───────────── Workouts and exercises ─────────────

const nextOrder = (rows: readonly { sortOrder: number }[]) =>
  rows.reduce((n, row) => Math.max(n, row.sortOrder), 0) + 1;

async function editWorkout(
  r: Repositories,
  plan: Plan,
  edit: Extract<BlueprintEdit, { kind: 'add_workout' | 'rename_workout' | 'delete_workout' }>,
  ctx: ServiceContext,
): Promise<Outcome> {
  if (edit.kind === 'add_workout') {
    const owned = await blueprintPhase(r, plan, edit.phaseId);
    if (!owned) return fail('not_found');
    if (!isName(edit.name)) return fail('bad_value');
    const siblings = (await r.blueprints.workoutsOfPlan(plan.id)).filter(
      (w) => w.phaseId === edit.phaseId,
    );
    const id = ctx.newId();
    await r.blueprints.insertWorkout({
      id,
      phaseId: edit.phaseId,
      name: edit.name.trim(),
      sortOrder: nextOrder(siblings),
      kind: 'normal',
    });
    return done(id);
  }

  const owned = await ownWorkout(r, plan, edit.workoutId);
  if (!owned) return fail('not_found');
  if (edit.kind === 'rename_workout') {
    if (!isName(edit.name)) return fail('bad_value');
    await r.blueprints.updateWorkout(edit.workoutId, { name: edit.name.trim() });
    return done();
  }

  // C-5: removing a workout retires all its slots. Its row stays while planned workouts refer
  // to it, and leaves the builder once it has no days (D-48).
  const slots = (await r.blueprints.slotsOfPlan(plan.id)).filter(
    (s) => s.cycleWorkoutId === edit.workoutId && s.retiredFromGroupWeek === null,
  );
  const removal = await planRemoveSlots(r, plan, owned.phases, slots, ctx);
  if (!removal.ok) return fail(removal.reason);
  await removal.apply();
  const planned = await r.plannedWorkouts.listByPlan(plan.id);
  if (!planned.some((w) => w.cycleWorkoutId === edit.workoutId)) {
    // A retired slot switched to this workout (D-48) keeps past workouts that used the one before.
    // It points back at that one, so deleting this workout doesn't cascade to a slot they need.
    for (const s of await r.blueprints.slotsOfPlan(plan.id)) {
      const used =
        s.cycleWorkoutId === edit.workoutId && planned.find((w) => w.cycleSlotId === s.id);
      if (used) await r.blueprints.updateSlot(s.id, { cycleWorkoutId: used.cycleWorkoutId });
    }
    await r.blueprints.deleteWorkout(edit.workoutId);
  }
  await afterContentChange(r, plan, owned.phase, [], ctx);
  return done(null, started(plan));
}

async function editExercise(
  r: Repositories,
  plan: Plan,
  edit: Extract<BlueprintEdit, { kind: 'add_exercise' | 'remove_exercise' | 'exercise' | 'sets' }>,
  ctx: ServiceContext,
): Promise<Outcome> {
  if (edit.kind === 'add_exercise') {
    const owned = await ownWorkout(r, plan, edit.workoutId);
    if (!owned) return fail('not_found');
    const skill = await r.skills.get(edit.skillId);
    if (!skill || skill.isArchived) return fail('skill_not_found');
    const id = ctx.newId();
    await r.blueprints.insertExercise({
      id,
      cycleWorkoutId: edit.workoutId,
      skillId: skill.id,
      sortOrder: nextOrder(await r.blueprints.exercisesOfWorkout(edit.workoutId)),
      supersetGroup: null,
      restSec: null,
      notes: null,
      sourceCycleExerciseId: null,
    });
    await r.blueprints.replaceSets(id, stored(id, defaultSets(skill), ctx));
    await afterContentChange(r, plan, owned.phase, [id], ctx);
    return done(id);
  }

  const owned = await ownExercise(r, plan, edit.exerciseId);
  if (!owned) return fail('not_found');
  const { exercise, phase } = owned;

  switch (edit.kind) {
    case 'remove_exercise': {
      const rest = (await r.blueprints.exercisesOfWorkout(exercise.cycleWorkoutId)).filter(
        (e) => e.id !== exercise.id,
      );
      await r.blueprints.deleteExercise(exercise.id);
      await writeOrder(r, rest, moveExercise(rest, '', 1));
      await afterContentChange(r, plan, phase, [], ctx);
      return done();
    }
    case 'exercise': {
      const rest = edit.restSec;
      if (
        rest !== undefined &&
        rest !== null &&
        !(Number.isInteger(rest) && rest >= 0 && rest <= MAX_REST_SEC)
      ) {
        return fail('bad_value');
      }
      await r.blueprints.updateExercise(exercise.id, {
        ...(rest !== undefined ? { restSec: rest } : {}),
        ...(edit.notes !== undefined ? { notes: edit.notes?.trim() || null } : {}),
      });
      return done();
    }
    case 'sets': {
      const skill = (await r.skills.get(exercise.skillId))!;
      const check = checkSets(edit.sets, skill);
      if (!check.ok) return fail(check.reason);
      await r.blueprints.replaceSets(exercise.id, stored(exercise.id, edit.sets, ctx));
      await afterContentChange(r, plan, phase, [exercise.id], ctx);
      return done();
    }
  }
}

const stored = (exerciseId: string, sets: readonly SetInput[], ctx: ServiceContext) =>
  sets.map((s, i) => ({ ...s, id: ctx.newId(), cycleExerciseId: exerciseId, setIndex: i + 1 }));

async function writeOrder(
  r: Repositories,
  before: readonly CycleExercise[],
  after: readonly CycleExercise[],
): Promise<void> {
  for (const e of after) {
    const was = before.find((b) => b.id === e.id)!;
    if (was.sortOrder !== e.sortOrder || was.supersetGroup !== e.supersetGroup) {
      await r.blueprints.updateExercise(e.id, {
        sortOrder: e.sortOrder,
        supersetGroup: e.supersetGroup,
      });
    }
  }
}

/** Reordering and supersets (FR-2.7). */
async function editOrder(
  r: Repositories,
  plan: Plan,
  edit: Extract<BlueprintEdit, { kind: 'move_exercise' | 'link_superset' | 'unlink_superset' }>,
  ctx: ServiceContext,
): Promise<Outcome> {
  const ids = edit.kind === 'link_superset' ? edit.exerciseIds : [edit.exerciseId];
  const owned = ids[0] === undefined ? null : await ownExercise(r, plan, ids[0]);
  if (!owned) return fail('not_found');
  const list = await r.blueprints.exercisesOfWorkout(owned.workout.id);
  if (!ids.every((id) => list.some((e) => e.id === id))) return fail('not_found');

  let after: CycleExercise[];
  if (edit.kind === 'move_exercise') after = moveExercise(list, edit.exerciseId, edit.direction);
  else if (edit.kind === 'unlink_superset') after = unlinkSuperset(list, edit.exerciseId);
  else {
    if (new Set(ids).size < 2) return fail('bad_value');
    after = linkSuperset(list, ids, ctx.newId());
  }
  await writeOrder(r, list, after);
  return done();
}

// ───────────── The schedule (D-20, C-5) ─────────────

const isWeekday = (n: number) => Number.isInteger(n) && n >= 0 && n <= 6;

async function editSchedule(
  r: Repositories,
  plan: Plan,
  edit: Extract<
    BlueprintEdit,
    { kind: 'add_slot' | 'remove_slot' | 'slot_workout' | 'slot_weekday' | 'copy_week' }
  >,
  ctx: ServiceContext,
): Promise<Outcome> {
  const changed = started(plan);
  switch (edit.kind) {
    case 'add_slot': {
      const owned = await blueprintPhase(r, plan, edit.phaseId);
      if (!owned) return fail('not_found');
      const workout = await ownWorkout(r, plan, edit.workoutId);
      if (!workout || workout.workout.phaseId !== edit.phaseId) return fail('not_found');
      if (!isCycleWeek(owned.phase, edit.cycleWeekIndex) || !isWeekday(edit.weekday)) {
        return fail('bad_value');
      }
      const slot = newSlot(
        owned.phase,
        await weekSlots(r, plan, owned.phase.id, edit.cycleWeekIndex),
        {
          id: ctx.newId(),
          cycleWorkoutId: edit.workoutId,
          cycleWeekIndex: edit.cycleWeekIndex,
          weekday: edit.weekday,
        },
      );
      await addSlots(r, plan, owned.phases, [slot], ctx);
      return done(slot.id, changed);
    }
    case 'remove_slot': {
      const owned = await ownSlot(r, plan, edit.slotId);
      if (!owned) return fail('not_found');
      const removal = await planRemoveSlots(r, plan, owned.phases, [owned.slot], ctx);
      if (!removal.ok) return fail(removal.reason);
      await removal.apply();
      return done(null, changed);
    }
    case 'slot_workout': {
      const owned = await ownSlot(r, plan, edit.slotId);
      if (!owned) return fail('not_found');
      const workout = await ownWorkout(r, plan, edit.workoutId);
      if (!workout || workout.workout.phaseId !== owned.slot.phaseId) return fail('not_found');
      const change = await planSwitchSlot(r, plan, owned.slot, edit.workoutId, ctx);
      if (!change.ok) return fail(change.reason);
      await change.apply();
      return done(null, changed);
    }
    case 'slot_weekday': {
      const owned = await ownSlot(r, plan, edit.slotId);
      if (!owned) return fail('not_found');
      // Re-pinning a running plan moves dates: FR-4.8, v1.1. A deload's copied slot follows its
      // source's day at start (D-30), so its own day can't be set.
      if (changed) return fail('not_draft');
      if (!isWeekday(edit.weekday) || owned.slot.sourceCycleSlotId !== null)
        return fail('bad_value');
      await r.blueprints.updateSlot(edit.slotId, { weekday: edit.weekday });
      return done();
    }
    case 'copy_week': {
      const owned = await blueprintPhase(r, plan, edit.phaseId);
      if (!owned) return fail('not_found');
      const { phase, phases } = owned;
      if (!isCycleWeek(phase, edit.from) || !isCycleWeek(phase, edit.to) || edit.from === edit.to) {
        return fail('bad_value');
      }
      const [source, target] = await Promise.all([
        weekSlots(r, plan, phase.id, edit.from),
        weekSlots(r, plan, phase.id, edit.to),
      ]);
      const removal = await planRemoveSlots(r, plan, phases, target, ctx);
      if (!removal.ok) return fail(removal.reason);
      await removal.apply();
      const copies = source.map((s, i) => ({
        ...s,
        id: ctx.newId(),
        cycleWeekIndex: edit.to,
        sortOrder: i + 1,
        retiredFromGroupWeek: null,
        sourceCycleSlotId: null,
      }));
      await addSlots(r, plan, phases, copies, ctx);
      return done(null, changed);
    }
  }
}

const isCycleWeek = (phase: Phase, week: number) =>
  Number.isInteger(week) && week >= 1 && week <= phase.cycleLengthWeeks;

async function weekSlots(r: Repositories, plan: Plan, phaseId: string, week: number) {
  return (await r.blueprints.slotsOfPlan(plan.id)).filter(
    (s) => s.phaseId === phaseId && s.cycleWeekIndex === week && s.retiredFromGroupWeek === null,
  );
}

function newSlot(
  phase: Phase,
  siblings: readonly CycleSlot[],
  fields: Pick<CycleSlot, 'id' | 'cycleWorkoutId' | 'cycleWeekIndex' | 'weekday'>,
): CycleSlot {
  return {
    ...fields,
    phaseId: phase.id,
    sortOrder: nextOrder(siblings),
    retiredFromGroupWeek: null,
    sourceCycleSlotId: null,
  };
}
