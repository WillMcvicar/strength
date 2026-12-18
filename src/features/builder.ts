// The Plan builder's view (DESIGN §7.10; FR-2.4–2.7, FR-2.9, FR-2.11, FR-2.12, FR-3.3b, FR-3.5,
// C-5, D-48): the plan's settings, its phases with their parts, and for each training phase its
// workouts, schedule and progression rules. Reads and words; the rules live in src/core.
import {
  cycleNote,
  fallbackOnlyLifts,
  keptForHistory,
  ruleFor,
  saveIssues,
  toDisplay,
  toKg,
  whereUsed,
  type IncreaseRuleSpec,
  type RuleInput,
  type SaveIssue,
  type SkillShape,
  type Unit,
} from '@/core';
import type { CycleSlot, Phase, PlanStatus, ReviewMode } from '@/core/types';
import type { Db } from '@/data/db';
import { repositories, type Blueprint } from '@/data/repositories';

import type { RibbonPhaseView } from './plans';
import { useLiveQuery } from './useLiveQuery';

export interface BuilderWorkoutView {
  id: string;
  name: string;
  /** "5 exercises". */
  exercises: string;
  /** "Mon and Fri in week A, Wed in week B", or "Not on any day". */
  usedOn: string;
  /** False once past workouts refer to it and it has no days left: it stays for history (D-48). */
  deletable: boolean;
}

export interface BuilderSlotView {
  id: string;
  weekday: number;
  /** "Mon". */
  day: string;
  workoutId: string;
  workoutName: string;
}

export interface BuilderCycleWeekView {
  index: number;
  /** "Week A". */
  label: string;
  slots: BuilderSlotView[];
}

export interface LiftRuleView {
  skillId: string;
  name: string;
  /** The lift's own rule, or null when it follows the phase's. */
  rule: RuleInput | null;
  /** "Same as phase", or the lift's own rule in words. */
  text: string;
}

export type BuilderPartView =
  | { kind: 'training'; weeks: string; cycles: string }
  | { kind: 'deload'; id: string; weeks: string };

export interface BuilderTrainingPhaseView {
  id: string;
  name: string;
  /** "12 wk · 2-wk cycle". */
  summary: string;
  /** Its parts when a deload sits inside it (FR-2.11, AC-57); empty otherwise. */
  parts: BuilderPartView[];
  trainingWeeks: number;
  cycleLengthWeeks: number;
  reviewMode: ReviewMode;
  rule: RuleInput;
  /** "Estimated from your top sets, or +2.5% without one". */
  ruleText: string;
  /** "12 training weeks = 6 cycles" with the partial-cycle notice (FR-2.5). */
  cycleNote: { text: string; partial: boolean };
  workouts: BuilderWorkoutView[];
  cycleWeeks: BuilderCycleWeekView[];
  lifts: LiftRuleView[];
  /** "Squat has no top set, so its increases will always use the fallback rule." */
  notes: string[];
}

export interface BuilderDeloadView {
  id: string;
  name: string;
  /** "week 7", "weeks 7–8". */
  weeks: string;
  lengthWeeks: number;
  /** Fractions: 0.5 volume, 0.9 load. */
  volumeFactor: number;
  loadFactor: number;
  rpeCap: number | null;
  workouts: { id: string; name: string; exercises: string }[];
  /** Inside a training phase, followed by its continuation (FR-2.11). */
  inside: boolean;
}

export type BuilderPhaseRowView =
  | { kind: 'training'; phase: BuilderTrainingPhaseView }
  | { kind: 'deload'; deload: BuilderDeloadView };

export interface BuilderIssueView {
  message: string;
  /** False for a week with no days, which Save confirms as a planned rest week (§7.10). */
  blocking: boolean;
}

export interface BuilderView {
  planId: string;
  name: string;
  description: string;
  status: PlanStatus;
  /** Length, cycles, days and deloads change only in a draft (FR-2.9, D-23). */
  draft: boolean;
  /** TM % and rules change until the first session is logged (FR-3.3b). */
  rulesOpen: boolean;
  /** A finished plan can't change. */
  ended: boolean;
  tmPercent: number;
  unit: Unit;
  /** The weight increment in the display unit, the step for a fixed rule. */
  increment: number;
  weekStart: 0 | 1;
  totalWeeks: number;
  ribbon: RibbonPhaseView[];
  rows: BuilderPhaseRowView[];
  phases: BuilderTrainingPhaseView[];
  deloads: BuilderDeloadView[];
  issues: BuilderIssueView[];
}

export type BuilderScreenView =
  | { status: 'loading' }
  | { status: 'failed'; error: Error }
  | { status: 'ready'; builder: BuilderView | null };

export function usePlanBuilder(planId: string): BuilderScreenView {
  const view = useLiveQuery((db) => readBuilder(db, planId), [planId]);
  if (view.status === 'loading' || view.status === 'failed') return view;
  return { status: 'ready', builder: view.data };
}

const WEEK_LETTERS = 'ABCDEFGH';
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const range = (word: string, from: number, to: number) =>
  from === to ? `${word} ${from}` : `${word}s ${from}–${to}`;
const trim = (n: number) => Number(n.toFixed(2));

/** A fixed step in the display unit; one given in the other unit only applies in both (C-8). */
function fixedStep(kg: number | null, lb: number | null, unit: Unit): string {
  const own = unit === 'lb' ? lb : kg;
  const other = unit === 'lb' ? kg : lb;
  const value =
    own ?? (other === null ? 0 : toDisplay(toKg(other, unit === 'lb' ? 'kg' : 'lb'), unit));
  return `${trim(value)} ${unit}`;
}

/** A suggested-increase rule in plain words (FR-3.5). */
export function ruleText(rule: IncreaseRuleSpec, unit: Unit): string {
  switch (rule.type) {
    case 'none':
      return 'No increase suggested';
    case 'percent':
      return `+${trim((rule.value ?? 0) * 100)}% each cycle`;
    case 'fixed':
      return `+${fixedStep(rule.value, rule.valueLb, unit)} each cycle`;
    case 'estimated': {
      const base = 'Estimated from your top sets';
      if (rule.fallbackType === 'percent') {
        return `${base}, or +${trim((rule.fallbackValue ?? 0) * 100)}% without one`;
      }
      if (rule.fallbackType === 'fixed') {
        return `${base}, or +${fixedStep(rule.fallbackValue, rule.fallbackValueLb, unit)} without one`;
      }
      return base;
    }
  }
}

const ISSUE_TEXT = (
  issue: SaveIssue,
  names: {
    phase: (id: string) => string;
    workout: (id: string) => string;
    exercise: (id: string) => string;
  },
): BuilderIssueView => {
  switch (issue.kind) {
    case 'no_days':
      return { message: 'Put at least one workout on a day.', blocking: true };
    case 'empty_week':
      return {
        message: `Week ${WEEK_LETTERS[issue.cycleWeekIndex - 1]} of ${names.phase(issue.phaseId)} has no workouts.`,
        blocking: false,
      };
    case 'empty_workout':
      return { message: `${names.workout(issue.workoutId)} has no exercises.`, blocking: true };
    case 'unused_workout':
      return {
        message: `${names.workout(issue.workoutId)} isn’t on any day. Put it on a day or delete it.`,
        blocking: true,
      };
    case 'ineligible_set':
      return {
        message: `${names.exercise(issue.exerciseId)} has a % of TM load, which it can’t use.`,
        blocking: true,
      };
  }
};

export async function readBuilder(db: Db, planId: string): Promise<BuilderView | null> {
  const r = repositories(db);
  const plan = await r.plans.get(planId);
  if (!plan) return null;
  const [settings, phases, slots, planned, sessions, overrides] = await Promise.all([
    r.settings.get(),
    r.blueprints.phasesOfPlan(planId),
    r.blueprints.slotsOfPlan(planId),
    r.plannedWorkouts.listByPlan(planId),
    r.sessions.ofPlan(planId),
    r.blueprints.increaseRulesOfPlan(planId),
  ]);
  const unit = settings.unit;
  const blueprints = new Map<string, Blueprint>();
  for (const p of phases.filter((p) => p.continuesPhaseId === null)) {
    const blueprint = await r.blueprints.loadBlueprint(p.id);
    if (blueprint) blueprints.set(p.id, blueprint);
  }
  const all = [...blueprints.values()];
  const workouts = all.flatMap((b) => b.workouts);
  const exercises = workouts.flatMap((w) => w.exercises);
  const skills = new Map(
    (await r.skills.getMany([...new Set(exercises.map((e) => e.exercise.skillId))])).map((s) => [
      s.id,
      s,
    ]),
  );
  const skillName = (id: string) => skills.get(id)?.name ?? 'Unknown exercise';
  const draft = plan.status === 'draft';
  const kept = new Set(
    draft
      ? []
      : keptForHistory(
          workouts.map((w) => w.workout),
          slots,
          new Set(planned.map((w) => w.cycleWorkoutId)),
        ),
  );
  const live = slots.filter((s) => s.retiredFromGroupWeek === null);

  const ordered = [...phases].sort((a, b) => a.sortOrder - b.sortOrder);
  const startWeek = new Map<string, number>();
  let week = 1;
  for (const p of ordered) {
    startWeek.set(p.id, week);
    week += p.lengthWeeks;
  }
  const weeksOf = (p: Phase) =>
    range('week', startWeek.get(p.id)!, startWeek.get(p.id)! + p.lengthWeeks - 1);

  const workoutView = (b: Blueprint, w: Blueprint['workouts'][number]): BuilderWorkoutView => ({
    id: w.workout.id,
    name: w.workout.name,
    exercises: plural(w.exercises.length, 'exercise'),
    usedOn:
      whereUsed(w.workout.id, live, b.phase.cycleLengthWeeks, settings.weekStart) ??
      'Not on any day',
    deletable: !kept.has(w.workout.id),
  });

  const trainingView = (root: Phase, b: Blueprint): BuilderTrainingPhaseView => {
    const group = ordered.filter((p) => p.id === root.id || p.continuesPhaseId === root.id);
    const trainingWeeks = group.reduce((n, p) => n + p.lengthWeeks, 0);
    const cycle = root.cycleLengthWeeks;
    const parts: BuilderPartView[] = [];
    if (group.length > 1) {
      let into = 0;
      const first = ordered.indexOf(group[0]!);
      const last = ordered.indexOf(group.at(-1)!);
      for (const p of ordered.slice(first, last + 1)) {
        if (p.type === 'deload') {
          parts.push({ kind: 'deload', id: p.id, weeks: weeksOf(p) });
          continue;
        }
        const from = Math.ceil((into + 1) / cycle);
        into += p.lengthWeeks;
        parts.push({
          kind: 'training',
          weeks: weeksOf(p),
          cycles: range('cycle', from, Math.ceil(into / cycle)),
        });
      }
    }
    const rule = ruleFor(root, [], '');
    const percentLifts = [
      ...new Set(
        b.workouts.flatMap((w) =>
          w.exercises
            .filter((e) =>
              e.sets.some((s) => s.loadType === 'percent_tm' || s.loadType === 'top_set'),
            )
            .map((e) => e.exercise.skillId),
        ),
      ),
    ];
    const lifts = percentLifts
      .map((skillId): LiftRuleView => {
        const own = overrides.find((o) => o.phaseId === root.id && o.skillId === skillId);
        const spec = own ? ruleFor(root, [own], skillId) : null;
        return {
          skillId,
          name: skillName(skillId),
          rule: spec,
          text: spec ? ruleText(spec, unit) : 'Same as phase',
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    const notes = fallbackOnlyLifts(
      root,
      overrides.filter((o) => o.phaseId === root.id),
      b.workouts.flatMap((w) =>
        w.exercises.map((e) => ({ skillId: e.exercise.skillId, sets: e.sets })),
      ),
    ).map(
      (id) =>
        `${skillName(id)} has no top set, so its increases will always use the fallback rule.`,
    );

    return {
      id: root.id,
      name: root.name,
      summary: `${trainingWeeks} wk · ${cycle}-wk cycle`,
      parts,
      trainingWeeks,
      cycleLengthWeeks: cycle,
      reviewMode: root.reviewMode,
      rule,
      ruleText: ruleText(rule, unit),
      cycleNote: cycleNote(trainingWeeks, cycle),
      workouts: b.workouts.map((w) => workoutView(b, w)),
      cycleWeeks: Array.from({ length: cycle }, (_, i) => ({
        index: i + 1,
        label: `Week ${WEEK_LETTERS[i]}`,
        slots: live
          .filter((s) => s.phaseId === root.id && s.cycleWeekIndex === i + 1)
          .sort(byDay(settings.weekStart))
          .map((s) => ({
            id: s.id,
            weekday: s.weekday,
            day: DAYS[s.weekday]!,
            workoutId: s.cycleWorkoutId,
            workoutName:
              b.workouts.find((w) => w.workout.id === s.cycleWorkoutId)?.workout.name ?? 'Workout',
          })),
      })),
      lifts,
      notes,
    };
  };

  const rows: BuilderPhaseRowView[] = [];
  const trainingPhases: BuilderTrainingPhaseView[] = [];
  const deloads: BuilderDeloadView[] = [];
  for (const [i, p] of ordered.entries()) {
    const b = blueprints.get(p.id);
    if (p.type === 'deload') {
      const next = ordered[i + 1];
      const deload: BuilderDeloadView = {
        id: p.id,
        name: p.name,
        weeks: weeksOf(p),
        lengthWeeks: p.lengthWeeks,
        volumeFactor: p.volumeFactor ?? 1,
        loadFactor: p.loadFactor ?? 1,
        rpeCap: p.rpeCap,
        workouts: (b?.workouts ?? []).map((w) => ({
          id: w.workout.id,
          name: w.workout.name,
          exercises: plural(w.exercises.length, 'exercise'),
        })),
        inside: next?.continuesPhaseId != null,
      };
      deloads.push(deload);
      if (!deload.inside) rows.push({ kind: 'deload', deload });
    } else if (p.continuesPhaseId === null && b) {
      const phase = trainingView(p, b);
      trainingPhases.push(phase);
      rows.push({ kind: 'training', phase });
    }
  }

  const names = {
    phase: (id: string) => phases.find((p) => p.id === id)?.name ?? 'this phase',
    workout: (id: string) => workouts.find((w) => w.workout.id === id)?.workout.name ?? 'A workout',
    exercise: (id: string) =>
      skillName(exercises.find((e) => e.exercise.id === id)?.exercise.skillId ?? ''),
  };
  const shapes = new Map<string, SkillShape>(skills);
  const issues = saveIssues({
    phases,
    workouts: workouts.map((w) => w.workout),
    exercises: exercises.map((e) => e.exercise),
    sets: exercises.flatMap((e) => e.sets),
    slots,
    skills: shapes,
  })
    .filter((i) => !(i.kind === 'unused_workout' && kept.has(i.workoutId)))
    .map((i) => ISSUE_TEXT(i, names));

  return {
    planId,
    name: plan.name,
    description: plan.description,
    status: plan.status,
    draft,
    rulesOpen: draft || sessions.length === 0,
    ended: plan.status === 'completed' || plan.status === 'abandoned',
    tmPercent: plan.defaultTmPercent,
    unit,
    increment: unit === 'kg' ? settings.weightIncrementKg : settings.weightIncrementLb,
    weekStart: settings.weekStart,
    totalWeeks: week - 1,
    ribbon: ordered.map((p) => ({ name: p.name, type: p.type, weeks: p.lengthWeeks })),
    rows,
    phases: trainingPhases,
    deloads,
    issues,
  };
}

const byDay = (weekStart: number) => (a: CycleSlot, b: CycleSlot) =>
  ((a.weekday - weekStart + 7) % 7) - ((b.weekday - weekStart + 7) % 7) ||
  a.sortOrder - b.sortOrder;
