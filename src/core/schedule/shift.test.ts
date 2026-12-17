// DESIGN §3.8: shifting, moving and undoing (FR-4.5, FR-4.6, FR-4.7, FR-4.13, FR-4.14, D-3, D-4,
// C-3), and the next workout reminder (FR-12.5, §2.6).
import { addDays } from '../dates';
import type { DateChange, PlannedWorkout } from '../types';
import {
  canUndo,
  describeMove,
  describeShift,
  missedWorkouts,
  nextReminder,
  planMove,
  planShift,
  programState,
} from './shift';

// Mon/Wed/Fri from Monday 14 September 2026; ids are "w3-mon" and so on.
const START = '2026-09-14';
const DAYS = { mon: 0, wed: 2, fri: 4 } as const;
type Day = keyof typeof DAYS;

const pw = (
  week: number,
  day: Day,
  status: PlannedWorkout['status'] = 'upcoming',
  over: Partial<PlannedWorkout> = {},
): PlannedWorkout => ({
  id: `w${week}-${day}`,
  planId: 'plan',
  phaseId: 'p',
  cycleGroupId: 'p',
  cycleWorkoutId: day === 'wed' ? 'B' : 'A',
  cycleSlotId: `s-${day}`,
  phaseCycleIndex: Math.ceil(week / 2),
  weekIndex: week,
  scheduledDate: addDays(START, 7 * (week - 1) + DAYS[day]),
  status,
  sessionId: null,
  skippedAt: null,
  ...over,
});

/** Weeks 1–`weeks` of Mon/Wed/Fri, with any statuses overridden by id. */
function schedule(
  weeks: number,
  statuses: Record<string, PlannedWorkout['status']> = {},
): PlannedWorkout[] {
  const out: PlannedWorkout[] = [];
  for (let w = 1; w <= weeks; w++) {
    for (const day of ['mon', 'wed', 'fri'] as const) {
      out.push(pw(w, day, statuses[`w${w}-${day}`] ?? 'upcoming'));
    }
  }
  return out;
}

/** Weeks 1–2 done, so week 3 is the one in play. */
const doneTo = (week: number) =>
  Object.fromEntries(
    Array.from({ length: week }, (_, i) => i + 1).flatMap((w) =>
      (['mon', 'wed', 'fri'] as const).map((d) => [`w${w}-${d}`, 'completed' as const]),
    ),
  );

const moved = (changes: readonly DateChange[]) =>
  Object.fromEntries(changes.map((c) => [c.id, `${c.from} → ${c.to}`]));

describe('planShift: push the rest back (FR-4.5)', () => {
  // AC-11's schedule: Monday of week 3 completed, today is that Monday.
  const workouts = schedule(4, { ...doneTo(2), 'w3-mon': 'completed' });
  const today = '2026-09-28';

  it('moves the anchor and every later open workout by the same offset, keeping their order', () => {
    const result = planShift(workouts, 'w3-wed', 2, today);
    expect(result).toEqual({
      ok: true,
      changes: expect.any(Array) as unknown,
      endDate: '2026-10-11',
    });
    if (!result.ok) return;
    expect(moved(result.changes)).toEqual({
      'w3-wed': '2026-09-30 → 2026-10-02',
      'w3-fri': '2026-10-02 → 2026-10-04',
      'w4-mon': '2026-10-05 → 2026-10-07',
      'w4-wed': '2026-10-07 → 2026-10-09',
      'w4-fri': '2026-10-09 → 2026-10-11',
    });
  });

  it('never moves completed or skipped workouts, even later ones', () => {
    const withSkip = workouts.map((w) =>
      w.id === 'w4-wed' ? { ...w, status: 'skipped' as const } : w,
    );
    const result = planShift(withSkip, 'w3-wed', 1, today);
    expect(result.ok && result.changes.map((c) => c.id)).toEqual([
      'w3-wed',
      'w3-fri',
      'w4-mon',
      'w4-fri',
    ]);
  });

  it('can start from a missed workout (§8.4, "Do now")', () => {
    const result = planShift(workouts, 'w3-wed', 3, '2026-10-03');
    expect(result.ok && result.changes[0]).toEqual({
      id: 'w3-wed',
      from: '2026-09-30',
      to: '2026-10-03',
    });
  });

  it('moves workouts sharing the anchor’s day that come after it in the cycle', () => {
    // After a single move (D-4), Wed and Fri of week 3 share Friday; Fri comes later in order.
    const shared = workouts.map((w) =>
      w.id === 'w3-wed' ? { ...w, scheduledDate: '2026-10-02' } : w,
    );
    const order = new Map([
      ['A', 1],
      ['B', 0],
    ]);
    const fromWed = planShift(shared, 'w3-wed', 1, today, order);
    expect(fromWed.ok && fromWed.changes.map((c) => c.id).slice(0, 2)).toEqual([
      'w3-wed',
      'w3-fri',
    ]);
    // From Friday, Wednesday's workout comes earlier in order, so it stays where it is.
    const fromFri = planShift(shared, 'w3-fri', 1, today, order);
    expect(fromFri.ok && fromFri.changes.map((c) => c.id)[0]).toBe('w3-fri');
  });

  it('rejects an anchor that is done or skipped', () => {
    expect(planShift(workouts, 'w3-mon', 2, today)).toEqual({ ok: false, reason: 'not_open' });
    expect(planShift(workouts, 'nope', 2, today)).toEqual({ ok: false, reason: 'not_open' });
  });

  it('changes nothing for an offset of 0', () => {
    expect(planShift(workouts, 'w3-wed', 0, today)).toEqual({
      ok: true,
      changes: [],
      endDate: '2026-10-09',
    });
  });
});

describe("AC-47 Push back can't stack", () => {
  it('rejects pushing Wednesday onto a skipped Friday (FR-4.6, D-3)', () => {
    const workouts = schedule(4, { ...doneTo(2), 'w3-mon': 'completed', 'w3-fri': 'skipped' });
    expect(planShift(workouts, 'w3-wed', 2, '2026-09-28')).toEqual({
      ok: false,
      reason: 'same_day',
      clash: { id: 'w3-fri', date: '2026-10-02' },
    });
  });
});

describe('planShift: pull forward (FR-4.6)', () => {
  it('pulls the rest forward when nothing blocks it', () => {
    // Today is Monday of week 3 and its workout is done; Wednesday comes forward a day.
    const workouts = schedule(4, { ...doneTo(2), 'w3-mon': 'completed' });
    const result = planShift(workouts, 'w3-wed', -1, '2026-09-28');
    expect(result.ok && moved(result.changes)['w3-wed']).toBe('2026-09-30 → 2026-09-29');
  });

  it('rejects landing on or before the last completed workout', () => {
    // Today is Monday of week 3 and its workout is done: Wed − 2 lands on it.
    const workouts = schedule(4, { ...doneTo(2), 'w3-mon': 'completed' });
    expect(planShift(workouts, 'w3-wed', -2, '2026-09-28')).toEqual({
      ok: false,
      reason: 'before_last_completed',
    });
  });
});

describe('AC-12 Pull forward (validation)', () => {
  it('rejects pulling tomorrow’s workout forward 2 days: it would land before today', () => {
    // Today is Tuesday 29 September; tomorrow is Wednesday's workout.
    const workouts = schedule(4, { ...doneTo(2), 'w3-mon': 'completed' });
    expect(planShift(workouts, 'w3-wed', -2, '2026-09-29')).toEqual({
      ok: false,
      reason: 'before_today',
    });
  });
});

describe("AC-19 Pull forward can't stack", () => {
  it('rejects pulling Wednesday onto today’s Monday workout, which isn’t done yet', () => {
    const workouts = schedule(4, doneTo(2));
    expect(planShift(workouts, 'w3-wed', -2, '2026-09-28')).toEqual({
      ok: false,
      reason: 'same_day',
      clash: { id: 'w3-mon', date: '2026-09-28' },
    });
  });
});

describe('planMove: move this one only (FR-4.7, D-4)', () => {
  const workouts = schedule(4, doneTo(2));
  const today = '2026-09-28';

  it('moves one workout and leaves the rest', () => {
    expect(planMove(workouts, 'w3-wed', '2026-10-01', today)).toEqual({
      ok: true,
      change: { id: 'w3-wed', from: '2026-09-30', to: '2026-10-01' },
      sharesDayWith: [],
    });
  });

  it('allows a busy day, and says which workouts are already there (AC-48)', () => {
    expect(planMove(workouts, 'w3-wed', '2026-10-02', today)).toEqual({
      ok: true,
      change: { id: 'w3-wed', from: '2026-09-30', to: '2026-10-02' },
      sharesDayWith: ['w3-fri'],
    });
  });

  it('doesn’t count a skipped workout as sharing the day', () => {
    const skipped = workouts.map((w) =>
      w.id === 'w3-fri' ? { ...w, status: 'skipped' as const } : w,
    );
    const result = planMove(skipped, 'w3-wed', '2026-10-02', today);
    expect(result.ok && result.sharesDayWith).toEqual([]);
  });

  it('rejects a date before today (AC-48), the same date, and a workout that isn’t open', () => {
    expect(planMove(workouts, 'w3-wed', '2026-09-27', today)).toEqual({
      ok: false,
      reason: 'before_today',
    });
    expect(planMove(workouts, 'w3-wed', '2026-09-30', today)).toEqual({
      ok: false,
      reason: 'same_date',
    });
    expect(planMove(workouts, 'w2-wed', '2026-10-01', today)).toEqual({
      ok: false,
      reason: 'not_open',
    });
  });

  it('can move a missed workout to today', () => {
    const result = planMove(workouts, 'w3-mon', '2026-09-30', '2026-09-30');
    expect(result.ok && result.change).toEqual({
      id: 'w3-mon',
      from: '2026-09-28',
      to: '2026-09-30',
    });
  });
});

describe('canUndo (FR-4.13, C-3)', () => {
  const changes: DateChange[] = [
    { id: 'w3-wed', from: '2026-09-30', to: '2026-10-02' },
    { id: 'w3-fri', from: '2026-10-02', to: '2026-10-04' },
  ];
  const after = schedule(4, doneTo(2)).map((w) => {
    const c = changes.find((x) => x.id === w.id);
    return c ? { ...w, scheduledDate: c.to } : w;
  });

  it('allows undoing the latest change while its workouts are still open', () => {
    expect(canUndo({ changes, undone: false, latest: true }, after)).toEqual({ ok: true });
  });

  it('refuses an older change, or one already undone', () => {
    expect(canUndo({ changes, undone: false, latest: false }, after)).toEqual({
      ok: false,
      reason: 'not_latest',
    });
    expect(canUndo({ changes, undone: true, latest: true }, after)).toEqual({
      ok: false,
      reason: 'undone',
    });
  });

  it('refuses once a workout it moved has been completed or skipped', () => {
    for (const status of ['completed', 'skipped'] as const) {
      const done = after.map((w) => (w.id === 'w3-fri' ? { ...w, status } : w));
      expect(canUndo({ changes, undone: false, latest: true }, done)).toEqual({
        ok: false,
        reason: 'workout_done',
      });
    }
  });

  it('ignores workouts that no longer exist', () => {
    const gone = after.filter((w) => w.id !== 'w3-fri');
    expect(canUndo({ changes, undone: false, latest: true }, gone)).toEqual({ ok: true });
  });
});

describe('missedWorkouts (FR-7.6)', () => {
  const plan = { status: 'active' as const, pausedOn: null, endedOn: null };

  it('lists open workouts dated before today, oldest first', () => {
    const workouts = schedule(2, { 'w1-mon': 'completed', 'w1-fri': 'skipped' });
    expect(missedWorkouts(workouts, '2026-09-23', plan).map((w) => w.id)).toEqual([
      'w1-wed',
      'w2-mon',
    ]);
  });

  it('leaves out one with a session in progress, and any while the plan is paused (C-2)', () => {
    const workouts = schedule(2);
    expect(
      missedWorkouts(workouts, '2026-09-17', plan, new Set(['w1-mon'])).map((w) => w.id),
    ).toEqual(['w1-wed']);
    expect(
      missedWorkouts(workouts, '2026-09-17', { ...plan, status: 'paused', pausedOn: '2026-09-14' }),
    ).toEqual([]);
  });
});

describe('programState (FR-4.14)', () => {
  it('is running while any workout is still to come', () => {
    expect(programState(schedule(2, doneTo(1)), '2026-09-24')).toBe('running');
    expect(programState([], '2026-09-24')).toBe('running');
  });

  it('is running on the last workout’s day, and while it is in progress', () => {
    const workouts = schedule(1, { 'w1-mon': 'completed', 'w1-wed': 'completed' });
    expect(programState(workouts, '2026-09-18')).toBe('running');
    expect(programState(workouts, '2026-09-19', new Set(['w1-fri']))).toBe('running');
  });

  it('is done when every workout is completed or skipped', () => {
    const workouts = schedule(1, {
      'w1-mon': 'completed',
      'w1-wed': 'skipped',
      'w1-fri': 'completed',
    });
    expect(programState(workouts, '2026-09-18')).toBe('done');
  });

  it('has ended with open workouts once the last day has passed with some missed', () => {
    const workouts = schedule(1, { 'w1-mon': 'completed', 'w1-fri': 'completed' });
    expect(programState(workouts, '2026-09-19')).toBe('ended_with_missed');
  });
});

describe('nextReminder (FR-12.5, §2.6)', () => {
  const named = (workouts: PlannedWorkout[]) =>
    workouts.map((w) => ({ ...w, name: w.cycleWorkoutId === 'B' ? 'Full body B' : 'Full body A' }));
  const workouts = named(schedule(2, { 'w1-mon': 'completed' }));

  it('is the next workout day at the chosen time', () => {
    // Tuesday: Wednesday's workout is next.
    expect(nextReminder(workouts, '2026-09-15', '12:00', '07:30')).toEqual({
      date: '2026-09-16',
      time: '07:30',
      names: ['Full body B'],
    });
  });

  it('is today while the time is still ahead, and the next workout day once it has passed', () => {
    expect(nextReminder(workouts, '2026-09-16', '07:00', '07:30')?.date).toBe('2026-09-16');
    expect(nextReminder(workouts, '2026-09-16', '07:30', '07:30')?.date).toBe('2026-09-18');
  });

  it('skips today once its workout is done, and names both workouts on a shared day', () => {
    const shared = workouts.map((w) =>
      w.id === 'w1-wed'
        ? { ...w, status: 'completed' as const }
        : w.id === 'w2-mon'
          ? { ...w, scheduledDate: '2026-09-18' }
          : w,
    );
    expect(nextReminder(shared, '2026-09-16', '06:00', '07:30')).toEqual({
      date: '2026-09-18',
      time: '07:30',
      names: ['Full body A', 'Full body A'],
    });
  });

  it('is null when no workout is left', () => {
    expect(nextReminder(workouts, '2026-10-01', '06:00', '07:30')).toBeNull();
  });
});

describe('schedule history summaries (FR-4.13, §4.3)', () => {
  it.each`
    offset | from            | expected
    ${2}   | ${'2026-09-30'} | ${'Pushed back 2 days from Wed 30 Sep'}
    ${1}   | ${'2026-09-30'} | ${'Pushed back 1 day from Wed 30 Sep'}
    ${-1}  | ${'2026-10-02'} | ${'Pulled forward 1 day from Fri 2 Oct'}
    ${-3}  | ${'2026-10-02'} | ${'Pulled forward 3 days from Fri 2 Oct'}
  `(
    'a shift of $offset from $from',
    ({ offset, from, expected }: { offset: number; from: string; expected: string }) => {
      expect(describeShift(offset, from)).toBe(expected);
    },
  );

  it('names a moved workout and both dates', () => {
    expect(describeMove('Full body A', '2026-09-30', '2026-10-02')).toBe(
      'Moved Full body A from Wed 30 Sep to Fri 2 Oct',
    );
  });
});
