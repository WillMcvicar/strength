// Cycle Reviews and the Final Review (FR-3.8, FR-3.9, FR-7.2a, DESIGN §7.8): the review screen's
// figures in plain words, the Today banner, and completing a review. The suggestions themselves
// are core's (`suggest`, `reviewReference`), stored on the review by the services; this reads them
// and words them.
import { useCallback, useEffect, useState } from 'react';

import {
  cycleKey,
  finalReviewBasis,
  formatLoad,
  reviewOrder,
  ruleFor,
  tmKg,
  toKg,
  type CycleReview,
  type CycleReviewItem,
  type IncreaseRuleSpec,
  type Phase,
  type PlannedWorkout,
  type ReviewDecision,
  type SetLog,
  type Unit,
} from '@/core';
import type { Db } from '@/data/db';
import { repositories, type Repositories } from '@/data/repositories';
import {
  completeReview,
  type CompleteReviewError,
  type ReviewChoice,
} from '@/services/completeReview';
import { dismissTip } from '@/services/dismissTip';
import { endPlan } from '@/services/endPlan';
import { openReview } from '@/services/openReview';

import { useDb } from './database';
import { windowPrs } from './prs';
import { syncWorkoutReminder } from './reminder';
import type { Outcome } from './schedule';
import { serviceContext } from './serviceContext';
import { useLiveQuery } from './useLiveQuery';

export type { ReviewChoice } from '@/services/completeReview';

export const FIRST_REVIEW_TIP = 'tip_first_review';

export interface ReviewItemView {
  skillId: string;
  name: string;
  previousOneRmKg: number;
  /** Null: "No increase suggested". */
  suggestedOneRmKg: number | null;
  /** The skill's TM% in this plan, for the TM line under any value (FR-3.2). */
  tmPercent: number;
  /** "From 100 kg × 3 @ RPE 8", "+5 kg rule", "+2.5% rule (no top sets this cycle)". */
  source: string;
  /** An estimate at or below the current 1RM (FR-3.5): "Best estimate 135 kg (below 140 kg)". */
  estimateNote: string | null;
  /** D-26: "For reference: heaviest single —, best est. 1RM 114 kg". */
  reference: string;
  /** What a completed review confirmed. */
  decision: ReviewDecision | null;
  confirmedOneRmKg: number | null;
}

export interface ReviewView {
  id: string;
  planId: string;
  kind: CycleReview['kind'];
  status: CycleReview['status'];
  /** "Well done — Cycle 2 complete!", "Well done — Strength cycle 2 complete!", "Program complete!". */
  title: string;
  /**
   * Under half the cycle's sessions were done (FR-3.8, D-51). It changes the words only: missed
   * sessions never change a suggestion.
   */
  mostlyMissed: boolean;
  /** "7 of 8 sessions · 1 PR". */
  summary: string;
  /** FR-6.2: the first review explains how increases work, once. */
  showTip: boolean;
  /** D-6: only the oldest pending review can be completed. */
  isOldest: boolean;
  unit: Unit;
  /** The weight increment in the display unit, for the ✎ sheet's step. */
  increment: number;
  items: ReviewItemView[];
}

type Loaded<T> = { status: 'loading' } | { status: 'failed'; error: Error } | T;

export type ReviewScreenView = Loaded<{ status: 'ready'; review: ReviewView | null }>;

/**
 * The review screen's view. Opening it recalculates a pending review first (D-21); one whose cycle
 * is no longer finished is withdrawn, and reads as null.
 */
export function useReview(reviewId: string): ReviewScreenView {
  const db = useDb();
  // Per review: the screen can be replaced by the next review without remounting.
  const [opened, setOpened] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    // A refresh that fails leaves the stored figures, which are still the review's.
    void openReview(db, { reviewId }, serviceContext())
      .catch(() => null)
      .finally(() => current && setOpened(reviewId));
    return () => {
      current = false;
    };
  }, [db, reviewId]);
  const view = useLiveQuery((d) => readReview(d, reviewId), [reviewId]);
  if (opened !== reviewId || view.status === 'loading') return { status: 'loading' };
  if (view.status === 'failed') return view;
  return { status: 'ready', review: view.data };
}

export async function readReview(db: Db, reviewId: string): Promise<ReviewView | null> {
  const r = repositories(db);
  const review = await r.reviews.get(reviewId);
  if (!review) return null;
  const [plan, settings, items, phases, workouts, rules, planSkills, all] = await Promise.all([
    r.plans.get(review.planId),
    r.settings.get(),
    r.reviews.items(review.id),
    r.blueprints.phasesOfPlan(review.planId),
    r.plannedWorkouts.listByPlan(review.planId),
    r.blueprints.increaseRulesOfPlan(review.planId),
    r.plans.skills(review.planId),
    r.reviews.listByPlan(review.planId),
  ]);
  if (!plan) return null;
  const skills = new Map(
    (await r.skills.getMany(items.map((i) => i.skillId))).map((s) => [s.id, s]),
  );
  const tmPercents = new Map(planSkills.map((s) => [s.skillId, s.tmPercent]));
  const rulePhaseId =
    review.kind === 'final' ? finalReviewBasis(phases, workouts).rulePhaseId : review.cycleGroupId;
  const rulePhase = phases.find((p) => p.id === rulePhaseId) ?? null;
  const unit = settings.unit;

  const sources = await Promise.all(
    items.map((i) => (i.sourceSetLogId ? r.sessions.getSet(i.sourceSetLogId) : null)),
  );
  const prs = await windowPrs(r, sessionIdsOf(reviewWindow(review, workouts)));
  const counted = `${review.sessionsCompleted} of ${review.sessionsPlanned} sessions`;
  const mostlyMissed =
    review.kind === 'cycle' && review.sessionsCompleted * 2 < review.sessionsPlanned;
  const seen = new Set(settings.seenTips);

  return {
    id: review.id,
    planId: review.planId,
    kind: review.kind,
    status: review.status,
    title:
      review.kind === 'final'
        ? 'Program complete!'
        : mostlyMissed
          ? `${cycleName(review, phases)} finished`
          : `Well done — ${cycleName(review, phases)} complete!`,
    mostlyMissed,
    summary: prs.length === 0 ? counted : `${counted} · ${prs.length} ${plural(prs.length, 'PR')}`,
    showTip: review.status === 'pending' && settings.tipsEnabled && !seen.has(FIRST_REVIEW_TIP),
    isOldest: reviewOrder(all, workouts)[0]?.id === review.id,
    unit,
    increment: unit === 'kg' ? settings.weightIncrementKg : settings.weightIncrementLb,
    items: items
      .map((item, i) => {
        const skill = skills.get(item.skillId);
        const rule = rulePhase ? ruleFor(rulePhase, rules, item.skillId) : null;
        const perSide = skill?.loadConvention === 'per_side';
        return {
          skillId: item.skillId,
          name: skill?.name ?? 'Unknown exercise',
          previousOneRmKg: item.previousOneRmKg,
          suggestedOneRmKg: item.suggestedOneRmKg,
          tmPercent: tmPercents.get(item.skillId) ?? plan.defaultTmPercent,
          source: sourceText(item, rule, sources[i] ?? null, unit, perSide),
          estimateNote: estimateNote(item, unit),
          reference: referenceText(item, unit),
          decision: item.decision,
          confirmedOneRmKg: item.confirmedOneRmKg,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/** The TM a 1RM gives: "TM 99 → 103.5 kg" (FR-3.8). */
export function reviewTmKg(item: Pick<ReviewItemView, 'tmPercent'>, oneRmKg: number): number {
  return tmKg(oneRmKg, item.tmPercent);
}

/** The choice each item starts with (§7.8): Accept when there's a suggestion, else Keep. */
export function defaultChoice(item: Pick<ReviewItemView, 'suggestedOneRmKg'>): ReviewChoice {
  return item.suggestedOneRmKg === null ? { decision: 'kept' } : { decision: 'accepted' };
}

/**
 * The choices to show and send for the items as they are now. The review can be refreshed while
 * it is open (D-21): an item with no choice yet takes its default, and one accepted whose
 * suggestion has gone is kept.
 */
export function resolveChoices(
  items: readonly ReviewItemView[],
  choices: Readonly<Record<string, ReviewChoice>>,
): Record<string, ReviewChoice> {
  return Object.fromEntries(
    items.map((item) => {
      const choice = choices[item.skillId] ?? defaultChoice(item);
      const stale = choice.decision === 'accepted' && item.suggestedOneRmKg === null;
      return [item.skillId, stale ? defaultChoice(item) : choice];
    }),
  );
}

/** The 1RM a choice confirms: the suggestion, an edited value, or the current one. */
export function chosenKg(
  item: Pick<ReviewItemView, 'previousOneRmKg' | 'suggestedOneRmKg'>,
  choice: ReviewChoice,
): number {
  if (choice.decision === 'edited') return choice.oneRmKg;
  if (choice.decision === 'accepted') return item.suggestedOneRmKg ?? item.previousOneRmKg;
  return item.previousOneRmKg;
}

/**
 * The primary button (§7.8): "Increase all" confirms every suggestion, so it is offered while
 * every item is at its default and one has a suggestion. Otherwise it confirms the choices shown.
 */
export function primaryLabel(
  items: readonly ReviewItemView[],
  choices: Readonly<Record<string, ReviewChoice>>,
): 'Increase all' | 'Confirm 1RMs' {
  const atDefaults = items.every(
    (item) =>
      (choices[item.skillId]?.decision ?? defaultChoice(item).decision) ===
      defaultChoice(item).decision,
  );
  const anySuggestion = items.some((item) => item.suggestedOneRmKg !== null);
  return atDefaults && anySuggestion ? 'Increase all' : 'Confirm 1RMs';
}

/** A value typed into the ✎ sheet, in the display unit, as kilograms. */
export function editedKg(value: number, unit: Unit): number {
  return toKg(value, unit);
}

// ── Wording (§7.8) ───────────────────────────────────────────────────────────────────────────

const plural = (n: number, word: string) => (n === 1 ? word : `${word}s`);

/**
 * "Cycle 2", or "Strength cycle 2" in a plan with more than one cycle group (FR-3.8). A deload
 * that splits a phase continues its group (D-14), so it doesn't count as another.
 */
export function cycleName(
  review: Pick<CycleReview, 'kind' | 'cycleGroupId' | 'phaseCycleIndex'>,
  phases: readonly Phase[],
): string {
  if (review.kind === 'final') return 'Final Review';
  const groups = phases.filter((p) => p.type === 'training' && p.continuesPhaseId === null);
  const group = phases.find((p) => p.id === review.cycleGroupId);
  if (groups.length > 1 && group) return `${group.name} cycle ${review.phaseCycleIndex}`;
  return `Cycle ${review.phaseCycleIndex}`;
}

function sourceText(
  item: CycleReviewItem,
  rule: IncreaseRuleSpec | null,
  set: SetLog | null,
  unit: Unit,
  perSide: boolean,
): string {
  if (item.suggestedOneRmKg === null) return 'No increase suggested';
  if (item.suggestionSource === 'estimated' && set && set.loadKg !== null && set.reps !== null) {
    const rpe = set.rpe === null ? '' : ` @ RPE ${set.rpe}`;
    return `From ${formatLoad(set.loadKg, unit, { perSide })} × ${set.reps}${rpe}`;
  }
  const label = rule ? ruleText(rule, item.isFallback, unit) : null;
  if (!label) return 'Suggested increase';
  return item.isFallback ? `${label} (no top sets this cycle)` : label;
}

/** "+2.5% rule", "+5 kg rule", "+10 lb rule" (C-8). */
function ruleText(rule: IncreaseRuleSpec, fallback: boolean, unit: Unit): string | null {
  const type = fallback ? rule.fallbackType : rule.type;
  const value = fallback ? rule.fallbackValue : rule.value;
  const valueLb = fallback ? rule.fallbackValueLb : rule.valueLb;
  if (type === 'percent' && value !== null) return `+${Number((value * 100).toFixed(2))}% rule`;
  if (type === 'fixed') {
    const kg = unit === 'lb' && valueLb !== null ? toKg(valueLb, 'lb') : value;
    if (kg !== null) return `${formatLoad(kg, unit, { signed: true })} rule`;
  }
  return null;
}

function estimateNote(item: CycleReviewItem, unit: Unit): string | null {
  if (item.suggestionSource !== 'estimated' || item.suggestedOneRmKg !== null) return null;
  if (item.referenceE1rmKg === null) return null;
  return `Best estimate ${formatLoad(item.referenceE1rmKg, unit)} (below ${formatLoad(
    item.previousOneRmKg,
    unit,
  )})`;
}

function referenceText(item: CycleReviewItem, unit: Unit): string {
  const show = (kg: number | null) => (kg === null ? '—' : formatLoad(kg, unit));
  return `For reference: heaviest single ${show(item.heaviestSingleKg)}, best est. 1RM ${show(
    item.referenceE1rmKg,
  )}`;
}

// ── Which sessions a review covers ───────────────────────────────────────────────────────────

/** A cycle review covers its cycle; the Final Review, the whole program. */
function reviewWindow(review: CycleReview, workouts: readonly PlannedWorkout[]): PlannedWorkout[] {
  if (review.kind === 'final') return [...workouts];
  return workouts.filter((w) => cycleKey(w) === cycleKey(review));
}

const sessionIdsOf = (workouts: readonly PlannedWorkout[]): string[] =>
  workouts.flatMap((w) => (w.status === 'completed' && w.sessionId ? [w.sessionId] : []));

// ── The Today banner (FR-7.2a, §7.2) ─────────────────────────────────────────────────────────

export interface PendingReviewView {
  reviewId: string;
  /** "Your Cycle 2 review is ready.", "Your Final Review is ready." */
  message: string;
}

/**
 * The oldest pending review (D-6) of the running plan. With no plan running, the one waiting on
 * the plan that finished last (FR-4.14), so its Final Review can still be done; once another
 * plan starts, an old plan's review no longer shows.
 */
export function usePendingReview(): Loaded<{ status: 'ready'; review: PendingReviewView | null }> {
  const view = useLiveQuery((db) => readPendingReview(db), []);
  if (view.status === 'loading' || view.status === 'failed') return view;
  return { status: 'ready', review: view.data };
}

export async function readPendingReview(db: Db): Promise<PendingReviewView | null> {
  const r = repositories(db);
  const plans = await r.plans.list();
  const running = plans.find((p) => p.status === 'active' || p.status === 'paused');
  const waiting = new Set((await r.reviews.pendingOf(plans.map((p) => p.id))).map((v) => v.planId));
  const plan = running
    ? running
    : plans
        .filter((p) => waiting.has(p.id))
        .sort((a, b) => (b.endedAt ?? '').localeCompare(a.endedAt ?? ''))[0];
  if (!plan || !waiting.has(plan.id)) return null;
  const oldest = await oldestPending(r, plan.id);
  if (!oldest) return null;
  const phases = await r.blueprints.phasesOfPlan(plan.id);
  return {
    reviewId: oldest.id,
    message:
      oldest.kind === 'final'
        ? 'Your Final Review is ready.'
        : `Your ${cycleName(oldest, phases)} review is ready.`,
  };
}

async function oldestPending(r: Repositories, planId: string): Promise<CycleReview | null> {
  const [reviews, workouts] = await Promise.all([
    r.reviews.listByPlan(planId),
    r.plannedWorkouts.listByPlan(planId),
  ]);
  return reviewOrder(reviews, workouts)[0] ?? null;
}

// ── After a session (§7.7) ───────────────────────────────────────────────────────────────────

/**
 * The review a finished session leads into: when it finished its cycle (or the program), Done
 * opens the oldest pending review, which is this cycle's unless an earlier one is waiting (D-6).
 */
export function useReviewAfterSession(sessionId: string): string | null {
  const view = useLiveQuery((db) => readReviewAfterSession(db, sessionId), [sessionId]);
  return view.status === 'ready' ? view.data : null;
}

export async function readReviewAfterSession(db: Db, sessionId: string): Promise<string | null> {
  const r = repositories(db);
  const session = await r.sessions.get(sessionId);
  if (!session?.planId || !session.plannedWorkoutId) return null;
  const [reviews, workouts] = await Promise.all([
    r.reviews.listByPlan(session.planId),
    r.plannedWorkouts.listByPlan(session.planId),
  ]);
  const workout = workouts.find((w) => w.id === session.plannedWorkoutId);
  if (!workout) return null;
  const order = reviewOrder(reviews, workouts);
  const finished = order.some((v) => v.kind === 'final' || cycleKey(v) === cycleKey(workout));
  return finished ? (order[0]?.id ?? null) : null;
}

// ── Actions (§8.3) ───────────────────────────────────────────────────────────────────────────

const COMPLETE_MESSAGES: Record<CompleteReviewError, string> = {
  not_found: 'This review is no longer waiting: its cycle has workouts left to do.',
  not_pending: 'This review is already done.',
  not_oldest: 'Finish your earlier review first.',
  no_suggestion: 'There’s no suggestion to accept. Keep the current value or set one.',
  bad_value: 'Enter a 1RM above zero.',
};

/** Where the screen goes after a review: the next one, the Program Summary, or Today (§7.8). */
export type AfterReview =
  { to: 'review'; reviewId: string } | { to: 'summary'; planId: string } | { to: 'today' };

export interface ReviewActions {
  /**
   * Completes the review. `thenEnd`: the review was opened from the End plan sheet's "Review now"
   * (§7.9), so once no review is left the plan is ended too.
   */
  complete: (
    reviewId: string,
    choices: Readonly<Record<string, ReviewChoice>>,
    thenEnd?: boolean,
  ) => Promise<Outcome<{ next: AfterReview }>>;
  dismissTip: () => Promise<void>;
  busy: boolean;
}

export function useReviewActions(): ReviewActions {
  const db = useDb();
  const [busy, setBusy] = useState(false);
  const complete = useCallback(
    async (
      reviewId: string,
      choices: Readonly<Record<string, ReviewChoice>>,
      thenEnd = false,
    ): Promise<Outcome<{ next: AfterReview }>> => {
      setBusy(true);
      try {
        const planId = (await repositories(db).reviews.get(reviewId))?.planId ?? null;
        const result = await completeReview(db, { reviewId, choices }, serviceContext());
        if (!result.ok) return { ok: false, message: COMPLETE_MESSAGES[result.reason] };
        syncWorkoutReminder(db).catch(() => null);
        return { ok: true, next: await nextAfter(db, planId!, result.planEnded, thenEnd) };
      } finally {
        setBusy(false);
      }
    },
    [db],
  );
  const dismiss = useCallback(async () => {
    await dismissTip(db, { key: FIRST_REVIEW_TIP }, serviceContext());
  }, [db]);
  return { complete, dismissTip: dismiss, busy };
}

async function nextAfter(
  db: Db,
  planId: string,
  planEnded: boolean,
  thenEnd: boolean,
): Promise<AfterReview> {
  const next = await oldestPending(repositories(db), planId);
  if (next) return { to: 'review', reviewId: next.id };
  if (planEnded) return { to: 'summary', planId };
  if (thenEnd) {
    // The sheet checked for a workout in progress first; if one started since, the plan keeps
    // running and its overview says why when End plan is tapped again.
    const ended = await endPlan(db, { planId }, serviceContext());
    syncWorkoutReminder(db).catch(() => null);
    if (ended.ok) return { to: 'summary', planId };
  }
  return { to: 'today' };
}
