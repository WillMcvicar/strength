// Blueprint edits after a plan starts (FR-2.9, C-5, D-48): which planned workouts a slot change
// adds, deletes or switches.
import { newTrainingPhase } from '../builder';
import { addDays } from '../dates';
import { planDraftDeloadInsert } from '../deload';
import type { CycleSlot, PlannedWorkout } from '../types';
import { openFrom, planSlotRemoval, plannedForNewSlot, startedWeek } from './edits';
import { generatePlannedWorkouts } from './generate';

const counter = (prefix = 'new') => {
  let n = 0;
  return () => `${prefix}${++n}`;
};

const START = '2026-09-14'; // a Monday
const block = newTrainingPhase('block1', 'plan'); // 12 weeks, 2-week cycles

const slot = (
  id: string,
  cycleWorkoutId: string,
  week: number,
  weekday: number,
  phaseId = 'block1',
): CycleSlot => ({
  id,
  phaseId,
  cycleWorkoutId,
  cycleWeekIndex: week,
  weekday,
  sortOrder: weekday,
  retiredFromGroupWeek: null,
  sourceCycleSlotId: null,
});

// Week A: Mon and Fri; week B: Wed.
const SLOTS = [slot('a-mon', 'A', 1, 1), slot('a-fri', 'A', 1, 5), slot('b-wed', 'B', 2, 3)];
const planned = () =>
  generatePlannedWorkouts(
    { planId: 'plan', startDate: START, phases: [block], slots: SLOTS },
    counter('pw'),
  );

/** Pushes every workout from plan week `fromWeek` on back by `days` (FR-4.5). */
const shifted = (workouts: PlannedWorkout[], fromWeek: number, days: number) =>
  workouts.map((w) =>
    w.weekIndex >= fromWeek ? { ...w, scheduledDate: addDays(w.scheduledDate, days) } : w,
  );

const NEW_SLOT = slot('a-wed', 'C', 1, 3);

describe('startedWeek (C-5)', () => {
  it('is 0 before the first workout, then the week of the latest one dated today or earlier', () => {
    expect(startedWeek(planned(), '2026-09-13')).toBe(0);
    expect(startedWeek(planned(), '2026-09-29')).toBe(3); // Tue, after Mon of week 3
    expect(startedWeek(planned(), '2026-10-04')).toBe(3); // Sun, after Fri of week 3
    expect(startedWeek([], '2026-10-04')).toBe(0);
  });
});

describe('plannedForNewSlot (C-5)', () => {
  const input = (workouts: PlannedWorkout[], today: string, over = {}) => ({
    planId: 'plan',
    startDate: START,
    phases: [block],
    slot: NEW_SLOT,
    slots: [...SLOTS, NEW_SLOT],
    workouts,
    today,
    ...over,
  });

  it('adds the slot to the weeks after the current one, on its weekday', () => {
    const rows = plannedForNewSlot(input(planned(), '2026-09-29'), counter('n'));
    expect(rows.map((r) => [r.weekIndex, r.scheduledDate, r.phaseCycleIndex])).toEqual([
      [5, '2026-10-14', 3],
      [7, '2026-10-28', 4],
      [9, '2026-11-11', 5],
      [11, '2026-11-25', 6],
    ]);
    expect(rows[0]).toEqual({
      id: 'n1',
      planId: 'plan',
      phaseId: 'block1',
      cycleGroupId: 'block1',
      cycleWorkoutId: 'C',
      cycleSlotId: 'a-wed',
      phaseCycleIndex: 3,
      weekIndex: 5,
      scheduledDate: '2026-10-14',
      status: 'upcoming',
      sessionId: null,
      skippedAt: null,
    });
  });

  it('adds it from week 1 before the plan has begun', () => {
    const rows = plannedForNewSlot(input([], '2026-09-01'), counter());
    expect(rows.map((r) => [r.weekIndex, r.scheduledDate])).toEqual([
      [1, '2026-09-16'],
      [3, '2026-09-30'],
      [5, '2026-10-14'],
      [7, '2026-10-28'],
      [9, '2026-11-11'],
      [11, '2026-11-25'],
    ]);
  });

  it('never dates one before today, in a week whose own workouts are all still ahead', () => {
    // Thursday of week 1 with nothing dated yet: week 1 is not reached, but its Wednesday is past.
    const rows = plannedForNewSlot(input([], '2026-09-17'), counter());
    expect(rows.map((r) => [r.weekIndex, r.scheduledDate])[0]).toEqual([3, '2026-09-30']);
  });

  it('follows a push back of the weeks it lands in (FR-4.5)', () => {
    const rows = plannedForNewSlot(input(shifted(planned(), 4, 2), '2026-09-29'), counter());
    expect(rows.map((r) => r.scheduledDate)).toEqual([
      '2026-10-16',
      '2026-10-30',
      '2026-11-13',
      '2026-11-27',
    ]);
  });

  it('takes the week’s most common offset, the earliest on a tie, so one moved workout doesn’t count', () => {
    const moved = shifted(planned(), 4, 2).map((w) =>
      w.weekIndex === 5 && w.cycleSlotId === 'a-fri'
        ? { ...w, scheduledDate: addDays(w.scheduledDate, 1) }
        : w,
    );
    const rows = plannedForNewSlot(input(moved, '2026-09-29'), counter());
    expect(rows[0]).toMatchObject({ weekIndex: 5, scheduledDate: '2026-10-16' });
  });

  it('borrows the nearest earlier week’s offset for a week with no workouts', () => {
    const withoutWeek7 = shifted(planned(), 4, 2).filter((w) => w.weekIndex !== 7);
    const rows = plannedForNewSlot(input(withoutWeek7, '2026-09-29'), counter());
    expect(rows[1]).toMatchObject({ weekIndex: 7, scheduledDate: '2026-10-30' });
  });

  it('ignores workouts that no longer have a slot', () => {
    const orphaned = shifted(planned(), 4, 2).map((w) =>
      w.weekIndex === 5 ? { ...w, cycleSlotId: null } : w,
    );
    const rows = plannedForNewSlot(input(orphaned, '2026-09-29'), counter());
    // Week 5 has nothing to read, so it takes week 4's +2.
    expect(rows[0]).toMatchObject({ weekIndex: 5, scheduledDate: '2026-10-16' });
  });

  it('skips a deload inside the phase and carries on in the continuation (D-1)', () => {
    const split = planDraftDeloadInsert([block], 6, 1, counter('p'));
    if (!split.ok) throw new Error('split failed');
    const rows = plannedForNewSlot(input([], '2026-09-01', { phases: split.phases }), counter());
    expect(rows.map((r) => [r.weekIndex, r.phaseId, r.cycleGroupId, r.phaseCycleIndex])).toEqual([
      [1, 'block1', 'block1', 1],
      [3, 'block1', 'block1', 2],
      [5, 'block1', 'block1', 3],
      [8, 'p2', 'block1', 4],
      [10, 'p2', 'block1', 5],
      [12, 'p2', 'block1', 6],
    ]);

    const deloadSlot = slot('d-wed', 'D', 1, 3, 'p1');
    const deload = plannedForNewSlot(
      input([], '2026-09-01', { phases: split.phases, slot: deloadSlot }),
      counter(),
    );
    expect(deload.map((r) => [r.weekIndex, r.phaseId, r.cycleGroupId, r.phaseCycleIndex])).toEqual([
      [7, 'p1', 'p1', 1],
    ]);
  });
});

describe('planSlotRemoval (C-5)', () => {
  const mondays = (workouts: PlannedWorkout[]) => workouts.filter((w) => w.cycleSlotId === 'a-mon');

  it('deletes the workouts still to do from today, and retires the slot after the ones kept', () => {
    const workouts = planned().map((w) =>
      w.cycleSlotId === 'a-mon' && w.weekIndex === 1 ? { ...w, status: 'completed' as const } : w,
    );
    // Monday of week 5: week 1 was done and week 3 was missed, so both stay.
    const removal = planSlotRemoval({
      slot: SLOTS[0]!,
      phases: [block],
      workouts,
      today: '2026-10-12',
    });
    const ids = (weeks: number[]) =>
      mondays(workouts)
        .filter((w) => weeks.includes(w.weekIndex))
        .map((w) => w.id);
    expect(removal).toEqual({ deleteIds: ids([5, 7, 9, 11]), retiredFromGroupWeek: 4 });
  });

  it('keeps skipped workouts too', () => {
    const workouts = planned().map((w) =>
      w.cycleSlotId === 'a-mon' && w.weekIndex === 7 ? { ...w, status: 'skipped' as const } : w,
    );
    const removal = planSlotRemoval({
      slot: SLOTS[0]!,
      phases: [block],
      workouts,
      today: '2026-09-01',
    });
    expect(removal.retiredFromGroupWeek).toBe(8);
    expect(removal.deleteIds).toHaveLength(5);
  });

  it('removes the slot itself when nothing of it is kept', () => {
    const removal = planSlotRemoval({
      slot: SLOTS[0]!,
      phases: [block],
      workouts: planned(),
      today: '2026-09-01',
    });
    expect(removal).toEqual({
      deleteIds: mondays(planned()).map((w) => w.id),
      retiredFromGroupWeek: null,
    });
  });

  it('counts the weeks of the cycle group, so a continuation carries on its numbering (D-14)', () => {
    const split = planDraftDeloadInsert([block], 6, 1, counter('p'));
    if (!split.ok) throw new Error('split failed');
    const workouts = generatePlannedWorkouts(
      { planId: 'plan', startDate: START, phases: split.phases, slots: SLOTS },
      counter('pw'),
    ).map((w) => (w.weekIndex === 8 ? { ...w, status: 'completed' as const } : w));
    // Plan week 8 is week 7 of block1's group (the deload is week 7 of the plan).
    const removal = planSlotRemoval({
      slot: SLOTS[0]!,
      phases: split.phases,
      workouts,
      today: '2026-11-16',
    });
    expect(removal.retiredFromGroupWeek).toBe(8);
  });
});

describe('openFrom (D-48)', () => {
  it('is the slot’s workouts still to do, dated today or later', () => {
    const workouts = planned().map((w) =>
      w.weekIndex === 5 && w.cycleSlotId === 'a-mon' ? { ...w, status: 'skipped' as const } : w,
    );
    expect(openFrom(workouts, 'a-mon', '2026-10-12').map((w) => w.weekIndex)).toEqual([7, 9, 11]);
    expect(openFrom(workouts, 'a-fri', '2026-10-16').map((w) => w.weekIndex)).toEqual([
      5, 7, 9, 11,
    ]);
  });
});
