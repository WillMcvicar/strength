// Blueprint edits after a plan starts (FR-2.9, C-5, D-48). A running plan's slots change only its
// future: a new slot is generated for the weeks after the current one, a removed slot loses the
// workouts still to do from today, and a slot switched to another workout switches those same
// workouts. Done, skipped and missed workouts are history and never change.
import { addDays, daysBetween, firstOnOrAfter } from '../dates';
import type { CycleSlot, LocalDate, Phase, PlannedWorkout } from '../types';
import { totalWeeks, weekPosition } from './generate';

type Dated = Pick<PlannedWorkout, 'scheduledDate' | 'weekIndex'>;

/**
 * The plan week the lifter has reached: the week of the latest workout dated today or earlier,
 * as the progress meter counts it (D-45), or 0 before the first one.
 */
export function startedWeek(workouts: readonly Dated[], today: LocalDate): number {
  return workouts
    .filter((w) => w.scheduledDate <= today)
    .reduce((week, w) => Math.max(week, w.weekIndex), 0);
}

export interface NewSlotInput {
  planId: string;
  startDate: LocalDate;
  phases: readonly Phase[];
  slot: CycleSlot;
  /** Every slot of the plan, for the weekday each existing workout was placed on. */
  slots: readonly CycleSlot[];
  workouts: readonly PlannedWorkout[];
  today: LocalDate;
}

/**
 * C-5: a slot added to a running plan is generated for the weeks after the current one, like
 * §3.6 generation. Each week keeps the offset its workouts were pushed back or pulled forward by
 * (FR-4.5): the offset most of them share, the earliest workout's on a tie, so a single moved
 * workout doesn't count. A week with none borrows the nearest earlier week's offset.
 */
export function plannedForNewSlot(input: NewSlotInput, newId: () => string): PlannedWorkout[] {
  const { slot } = input;
  const weekdayOf = new Map(input.slots.map((s) => [s.id, s.weekday]));
  const weekStart = (week: number) => addDays(input.startDate, 7 * (week - 1));

  const offsets = new Map<number, number>();
  const byWeek = new Map<number, PlannedWorkout[]>();
  for (const w of [...input.workouts].sort((a, b) =>
    a.scheduledDate.localeCompare(b.scheduledDate),
  )) {
    if (w.cycleSlotId === null || !weekdayOf.has(w.cycleSlotId)) continue;
    byWeek.set(w.weekIndex, [...(byWeek.get(w.weekIndex) ?? []), w]);
  }
  for (const [week, workouts] of byWeek) {
    const counts = new Map<number, number>();
    for (const w of workouts) {
      const base = firstOnOrAfter(weekStart(week), weekdayOf.get(w.cycleSlotId!)!);
      const offset = daysBetween(base, w.scheduledDate);
      counts.set(offset, (counts.get(offset) ?? 0) + 1);
    }
    // Map keeps insertion order, which is date order, so the first maximum is the earliest.
    let best = 0;
    let bestCount = 0;
    for (const [offset, count] of counts) {
      if (count > bestCount) [best, bestCount] = [offset, count];
    }
    offsets.set(week, best);
  }

  const rows: PlannedWorkout[] = [];
  const started = startedWeek(input.workouts, input.today);
  let offset = 0;
  for (let week = 1; week <= totalWeeks(input.phases); week++) {
    offset = offsets.get(week) ?? offset;
    if (week <= started) continue;
    const pos = weekPosition(input.phases, week);
    if (pos.cycleGroupId !== slot.phaseId || pos.cycleWeekIndex !== slot.cycleWeekIndex) continue;
    const scheduledDate = addDays(firstOnOrAfter(weekStart(week), slot.weekday), offset);
    // A week not yet reached can have days already behind today: a new day there would be born
    // missed, so it starts from today.
    if (scheduledDate < input.today) continue;
    rows.push({
      id: newId(),
      planId: input.planId,
      phaseId: pos.phase.id,
      cycleGroupId: pos.cycleGroupId,
      cycleWorkoutId: slot.cycleWorkoutId,
      cycleSlotId: slot.id,
      phaseCycleIndex: pos.phaseCycleIndex,
      weekIndex: week,
      scheduledDate,
      status: 'upcoming',
      sessionId: null,
      skippedAt: null,
    });
  }
  return rows;
}

/** A slot's workouts still to do, dated today or later: the ones a slot edit may change (D-48). */
export function openFrom(
  workouts: readonly PlannedWorkout[],
  slotId: string,
  today: LocalDate,
): PlannedWorkout[] {
  return workouts.filter(
    (w) => w.cycleSlotId === slotId && w.status === 'upcoming' && w.scheduledDate >= today,
  );
}

export interface SlotRemoval {
  deleteIds: string[];
  /** The group week the slot stops at, or null when nothing of it is kept and it can go. */
  retiredFromGroupWeek: number | null;
}

/**
 * C-5: removing a slot from a running plan deletes its workouts still to do from today on.
 * Done, skipped and missed ones stay, and the slot is retired after the last of them, counted in
 * weeks of its cycle group (D-14) so a continuation carries on the numbering.
 */
export function planSlotRemoval(input: {
  slot: CycleSlot;
  phases: readonly Phase[];
  workouts: readonly PlannedWorkout[];
  today: LocalDate;
}): SlotRemoval {
  const own = input.workouts.filter((w) => w.cycleSlotId === input.slot.id);
  const open = new Set(openFrom(own, input.slot.id, input.today));
  const kept = own.filter((w) => !open.has(w));
  const lastWeek = kept.reduce(
    (n, w) => Math.max(n, weekPosition(input.phases, w.weekIndex).weeksIntoGroup),
    0,
  );
  return {
    deleteIds: [...open].map((w) => w.id),
    retiredFromGroupWeek: kept.length === 0 ? null : lastWeek + 1,
  };
}
