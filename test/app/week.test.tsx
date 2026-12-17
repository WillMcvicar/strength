// The Week tab, Workout detail and the plan overview (FR-8.1–8.4, D-7, DESIGN §7.3), rendered from
// view-model states with the hooks mocked.
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import WeekScreen from '../../app/(tabs)/week';
import PlanOverviewScreen from '../../app/plan/[id]/overview';
import WorkoutDetailScreen from '../../app/workout/[id]';
import type { PlannedWorkout } from '@/core';
import {
  useScheduleActions,
  useScheduleHistory,
  useScheduleScope,
  type ScheduleActions,
  type ScheduleHistoryRow,
  type ScheduleScopeView,
} from '@/features/schedule';
import { usePlanOneRms } from '@/features/oneRms';
import { useEndPlan, usePlanEnding } from '@/features/programSummary';
import { useStartWorkout } from '@/features/today';
import {
  usePlanOverview,
  useWeek,
  useWorkoutDetail,
  type PlanOverviewView,
  type WeekScreenView,
  type WorkoutDetailView,
} from '@/features/week';

const mockRouter = { back: jest.fn(), push: jest.fn(), replace: jest.fn() };
jest.mock('expo-router', () => ({
  router: {
    back: () => mockRouter.back(),
    push: (href: string) => mockRouter.push(href),
    replace: (href: string) => mockRouter.replace(href),
  },
  useLocalSearchParams: () => ({ id: 'pw1' }),
}));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native');
  return { SafeAreaView: View };
});
jest.mock('@/features/week', () => ({
  useWeek: jest.fn(),
  useWorkoutDetail: jest.fn(),
  usePlanOverview: jest.fn(),
}));
jest.mock('@/features/schedule', () => ({
  ...jest.requireActual('@/features/schedule'),
  useScheduleActions: jest.fn(),
  useScheduleScope: jest.fn(),
  useScheduleHistory: jest.fn(),
}));
jest.mock('@/features/today', () => ({ useStartWorkout: jest.fn() }));
jest.mock('@/features/oneRms', () => ({
  usePlanOneRms: jest.fn(() => ({ status: 'ready', oneRms: null })),
}));
jest.mock('@/features/programSummary', () => ({
  ...jest.requireActual('@/features/programSummary'),
  usePlanEnding: jest.fn(() => ({ status: 'ready', plan: null })),
  useEndPlan: jest.fn(() => ({ end: jest.fn(), busy: false })),
}));

const start = jest.fn();
jest.mocked(useStartWorkout).mockReturnValue({ start, startAdHoc: jest.fn(), starting: false });
const schedule: jest.Mocked<ScheduleActions> = {
  doNow: jest.fn(),
  shift: jest.fn().mockResolvedValue({ ok: true }),
  move: jest.fn().mockResolvedValue({ ok: true }),
  skip: jest.fn().mockResolvedValue({ ok: true }),
  undo: jest.fn().mockResolvedValue({ ok: true }),
  busy: false,
};
jest.mocked(useScheduleActions).mockReturnValue(schedule);

// Mon/Wed/Fri from Monday 14 September; pw1 is Wednesday's Full body A, and today is Monday.
const pw = (id: string, date: string, over: Partial<PlannedWorkout> = {}): PlannedWorkout => ({
  id,
  planId: 'plan',
  phaseId: 'p',
  cycleGroupId: 'p',
  cycleWorkoutId: id === 'pw1' ? 'A' : 'B',
  cycleSlotId: null,
  phaseCycleIndex: 1,
  weekIndex: 1,
  scheduledDate: date,
  status: 'upcoming',
  sessionId: null,
  skippedAt: null,
  ...over,
});
const scope = (workouts: PlannedWorkout[]): ScheduleScopeView => ({
  today: '2026-09-14',
  workoutId: 'pw1',
  name: 'Full body A',
  date: '2026-09-16',
  workouts,
  names: new Map([
    ['A', 'Full body A'],
    ['B', 'Full body B'],
  ]),
  sortOrder: new Map(),
});
const week = [pw('pw0', '2026-09-14'), pw('pw1', '2026-09-16'), pw('pw2', '2026-09-18')];

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(useScheduleScope).mockReturnValue({ status: 'ready', scope: null });
  jest.mocked(useScheduleHistory).mockReturnValue({ status: 'ready', rows: [] });
});

const thisWeek: WeekScreenView = {
  planId: 'plan',
  range: { start: '2026-09-14', end: '2026-09-20' },
  isThisWeek: true,
  header: 'Plan week 9',
  footer: 'Strength · Cycle 4 (week B)',
  days: [
    {
      date: '2026-09-14',
      workouts: [{ workoutId: 'mon', name: 'Full body B', status: 'completed' }],
    },
    { date: '2026-09-15', workouts: [] },
    {
      date: '2026-09-16',
      workouts: [
        { workoutId: 'wed', name: 'Full body A', status: 'today' },
        { workoutId: 'moved', name: 'Full body B', status: 'today' },
      ],
    },
    { date: '2026-09-17', workouts: [] },
    {
      date: '2026-09-18',
      workouts: [{ workoutId: 'fri', name: 'Full body B', status: 'upcoming' }],
    },
    { date: '2026-09-19', workouts: [] },
    { date: '2026-09-20', workouts: [] },
  ],
};

describe('Week (FR-8.1, FR-8.2, §7.3)', () => {
  const show = (week: WeekScreenView | null) =>
    jest.mocked(useWeek).mockReturnValue({ status: 'ready', week });

  it('lists the seven days with workout names, statuses and "Rest", under the plan week', async () => {
    show(thisWeek);
    await render(<WeekScreen />);

    expect(screen.getByText('14–20 Sep')).toBeTruthy();
    expect(screen.getByText('Plan week 9')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Monday 14 September, Full body B, Done' }),
    ).toBeTruthy();
    expect(screen.getByLabelText('Tuesday 15 September, rest')).toHaveTextContent('Rest');
    expect(screen.getAllByText('Rest')).toHaveLength(4);
    expect(
      screen.getByRole('button', { name: 'Friday 18 September, Full body B, Upcoming' }),
    ).toBeTruthy();
    expect(screen.getByText('Strength · Cycle 4 (week B)')).toBeTruthy();
  });

  it('shows both workouts on a day with two (FR-4.7, D-4)', async () => {
    show(thisWeek);
    await render(<WeekScreen />);

    expect(
      screen.getByRole('button', { name: 'Wednesday 16 September, Full body A, Today' }),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Wednesday 16 September, Full body B, Today' }),
    ).toBeTruthy();
  });

  it('steps between weeks with ‹ ›, and the dates come back to this week', async () => {
    show(thisWeek);
    await render(<WeekScreen />);
    const offsets = () => jest.mocked(useWeek).mock.calls.map(([offset]) => offset);

    await fireEvent.press(screen.getByRole('button', { name: 'Next week' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Next week' }));
    expect(offsets().at(-1)).toBe(2);
    await fireEvent.press(screen.getByRole('button', { name: 'Previous week' }));
    expect(offsets().at(-1)).toBe(1);

    show({ ...thisWeek, isThisWeek: false, range: { start: '2026-09-21', end: '2026-09-27' } });
    await fireEvent.press(screen.getByRole('button', { name: 'Next week' }));
    await fireEvent.press(screen.getByRole('button', { name: '21 to 27 September' }));
    expect(offsets().at(-1)).toBe(0);
  });

  it('opens Workout detail from a day, and the plan overview from the footer', async () => {
    show(thisWeek);
    await render(<WeekScreen />);

    await fireEvent.press(
      screen.getByRole('button', { name: 'Monday 14 September, Full body B, Done' }),
    );
    expect(mockRouter.push).toHaveBeenCalledWith('/workout/mon');
    await fireEvent.press(screen.getByRole('button', { name: 'View whole plan' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/plan/plan/overview');
  });

  it('keeps the last week on screen while the next one loads', async () => {
    show(thisWeek);
    await render(<WeekScreen />);
    jest.mocked(useWeek).mockReturnValue({ status: 'loading' });
    await fireEvent.press(screen.getByRole('button', { name: 'Next week' }));

    expect(screen.getByText('14–20 Sep')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Next week' })).toBeTruthy();
  });

  it('leaves out the plan week and phase in a week with no workouts', async () => {
    show({
      ...thisWeek,
      header: null,
      footer: null,
      days: thisWeek.days.map((d) => ({ ...d, workouts: [] })),
    });
    await render(<WeekScreen />);

    expect(screen.getAllByText('Rest')).toHaveLength(7);
    expect(screen.queryByText(/Plan week/)).toBeNull();
  });

  it('offers templates when there is no plan', async () => {
    show(null);
    await render(<WeekScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Browse templates' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/plans');
  });

  it('says so when the week cannot be read', async () => {
    jest.mocked(useWeek).mockReturnValue({ status: 'failed', error: new Error('boom') });
    await render(<WeekScreen />);
    expect(screen.getByRole('alert')).toHaveTextContent(/Couldn't load this week/);
  });
});

const detail: WorkoutDetailView = {
  workoutId: 'pw1',
  name: 'Full body A',
  date: '2026-09-16',
  status: 'today',
  context: 'Strength · Cycle 4 · Week 9 of 13',
  unit: 'kg',
  durationMin: 55,
  sessionId: null,
  canStart: true,
  canDoNow: false,
  canReschedule: true,
  rows: [
    {
      exerciseId: 'e1',
      name: 'Squat',
      sets: 5,
      groups: [
        {
          sets: 5,
          target: { reps: [5] },
          load: { kg: 90, perSide: false, added: false },
          rpe: { min: 7, max: 8 },
          topSet: false,
          increased: false,
        },
      ],
      restSec: 180,
      inSuperset: false,
    },
  ],
};

describe('Workout detail (§7.3)', () => {
  const show = (d: WorkoutDetailView | null) =>
    jest.mocked(useWorkoutDetail).mockReturnValue({ status: 'ready', detail: d });

  it('shows the date, status, position and exercises with loads', async () => {
    show(detail);
    await render(<WorkoutDetailScreen />);

    expect(screen.getByRole('header', { name: 'Full body A' })).toBeTruthy();
    expect(screen.getByLabelText('Wednesday 16 September')).toHaveTextContent('Wed 16 Sep');
    expect(screen.getByLabelText('Today')).toBeTruthy();
    expect(screen.getByText('Strength · Cycle 4 · Week 9 of 13')).toBeTruthy();
    expect(screen.getByLabelText('About 55 minutes')).toBeTruthy();
    expect(
      screen.getByLabelText('Squat, 5 sets of 5 reps, at RPE 7 to 8, 90 kilograms'),
    ).toBeTruthy();
  });

  it("starts today's workout and opens the session in its place (FR-9.1)", async () => {
    start.mockResolvedValue({ ok: true, sessionId: 's1' });
    show(detail);
    await render(<WorkoutDetailScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Start workout' }));
    expect(start).toHaveBeenCalledWith('pw1');
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/session/s1'));
  });

  it('says why a workout could not start', async () => {
    start.mockResolvedValue({
      ok: false,
      message: 'A workout is already in progress. Resume it first.',
    });
    show(detail);
    await render(<WorkoutDetailScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Start workout' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/already in progress/);
  });

  it('has no Start for a workout on another day', async () => {
    show({ ...detail, status: 'upcoming', canStart: false });
    await render(<WorkoutDetailScreen />);
    expect(screen.queryByRole('button', { name: 'Start workout' })).toBeNull();
  });

  it('resumes a workout in progress, and opens a finished one’s session', async () => {
    show({
      ...detail,
      status: 'in_progress',
      sessionId: 's1',
      canStart: false,
      canReschedule: false,
    });
    const { rerender } = await render(<WorkoutDetailScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Resume' }));
    expect(mockRouter.replace).toHaveBeenCalledWith('/session/s1');

    show({
      ...detail,
      status: 'completed',
      sessionId: 's1',
      canStart: false,
      canReschedule: false,
      rows: [],
    });
    await rerender(<WorkoutDetailScreen />);
    expect(screen.getByText('Done. The session shows what you lifted.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'View session' }));
    expect(mockRouter.replace).toHaveBeenCalledWith('/history/s1');
    // Nothing left to move or skip.
    expect(screen.queryByRole('button', { name: 'Move this one only' })).toBeNull();
  });

  it('FR-7.6: does a missed workout now and opens its session', async () => {
    schedule.doNow.mockResolvedValue({ ok: true, sessionId: 's2' });
    show({ ...detail, status: 'missed', canStart: false, canDoNow: true });
    await render(<WorkoutDetailScreen />);

    expect(screen.queryByRole('button', { name: 'Start workout' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pull forward' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Do now and push the rest back' }));
    expect(schedule.doNow).toHaveBeenCalledWith('pw1');
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/session/s2'));
  });

  it('D-4: moves only this workout, warning before a day that has one already', async () => {
    jest.mocked(useScheduleScope).mockReturnValue({ status: 'ready', scope: scope(week) });
    show({ ...detail, status: 'upcoming', canStart: false });
    await render(<WorkoutDetailScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Move this one only' }));
    expect(screen.getByRole('header', { name: 'Move Full body A' })).toBeTruthy();
    // It starts on the day after its own, which is free.
    expect(screen.getByLabelText('New date: Thursday 17 September')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Move' })).toBeEnabled();

    await fireEvent.press(screen.getByRole('button', { name: 'A day later' }));
    expect(screen.getByRole('alert')).toHaveTextContent('You’ll have 2 workouts on Fri');
    await fireEvent.press(screen.getByRole('button', { name: 'Move anyway' }));
    expect(schedule.move).toHaveBeenCalledWith('pw1', '2026-09-18');
    await waitFor(() =>
      expect(screen.queryByRole('header', { name: 'Move Full body A' })).toBeNull(),
    );
  });

  it('FR-4.5: previews a push back, and says why a pull forward can’t stack (D-3)', async () => {
    jest.mocked(useScheduleScope).mockReturnValue({ status: 'ready', scope: scope(week) });
    show({ ...detail, status: 'upcoming', canStart: false });
    await render(<WorkoutDetailScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Push rest back' }));
    expect(
      screen.getByText('Wed 16 → Thu 17, Fri 18 → Sat 19. Plan now ends Sat 19 Sep.'),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'One day more' }));
    expect(
      screen.getByText('Wed 16 → Fri 18, Fri 18 → Sun 20. Plan now ends Sun 20 Sep.'),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: 'Pull forward' }));
    // Wednesday − 2 is Monday, where Monday's workout (not yet done) stays.
    expect(screen.getByRole('alert')).toHaveTextContent(
      'That would put two workouts on Mon 14 Sep: Full body B is there already. To share a day, use Move this one only.',
    );
    expect(screen.getByRole('button', { name: 'Pull forward 2 days' })).toBeDisabled();

    await fireEvent.press(screen.getByRole('radio', { name: 'Push back' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Push back 2 days' }));
    expect(schedule.shift).toHaveBeenCalledWith('pw1', 2);
  });

  it('FR-4.12: skips after a confirmation, and shows a refusal in place', async () => {
    jest.mocked(useScheduleScope).mockReturnValue({ status: 'ready', scope: scope(week) });
    schedule.skip.mockResolvedValueOnce({
      ok: false,
      message: 'Finish or discard the workout in progress first.',
    });
    show({ ...detail, status: 'upcoming', canStart: false });
    await render(<WorkoutDetailScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Skip' }));
    expect(screen.getByRole('header', { name: 'Skip Full body A?' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Skip workout' }));
    expect(
      await screen.findByText('Finish or discard the workout in progress first.'),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Skip workout' }));
    expect(schedule.skip).toHaveBeenCalledTimes(2);
    await waitFor(() =>
      expect(screen.queryByRole('header', { name: 'Skip Full body A?' })).toBeNull(),
    );
  });

  it('closes, and says so when the workout has gone', async () => {
    show(null);
    await render(<WorkoutDetailScreen />);

    expect(screen.getByRole('alert')).toHaveTextContent('This workout is no longer in your plan.');
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(mockRouter.back).toHaveBeenCalled();
  });
});

const overview: PlanOverviewView = {
  name: 'Beginner Strength',
  ribbon: [
    { name: 'Block 1', type: 'training', weeks: 1 },
    { name: 'Deload', type: 'deload', weeks: 1 },
  ],
  progress: {
    currentWeek: 1,
    totalWeeks: 2,
    pctSessions: 1 / 6,
    adherence: 1,
    completed: 1,
    total: 6,
  },
  rows: [
    {
      weekIndex: 1,
      phaseIndex: 0,
      label: null,
      cells: [
        { workoutId: 'a1', name: 'Full body A', date: '2026-09-14', status: 'completed' },
        { workoutId: 'b1', name: 'Full body B', date: '2026-09-16', status: 'today' },
        { workoutId: 'a2', name: 'Full body A', date: '2026-09-18', status: 'upcoming' },
      ],
    },
    {
      weekIndex: 2,
      phaseIndex: 1,
      label: 'Deload',
      cells: [
        { workoutId: 'd1', name: 'Full body B', date: '2026-09-21', status: 'upcoming' },
        { workoutId: 'd2', name: 'Full body A', date: '2026-09-23', status: 'upcoming' },
        { workoutId: 'd3', name: 'Full body B', date: '2026-09-25', status: 'upcoming' },
      ],
    },
  ],
};

describe('Plan overview (FR-8.4, FR-8.3, §7.3)', () => {
  it('shows a row per week, the deload labelled, and each workout’s status', async () => {
    jest.mocked(usePlanOverview).mockReturnValue({ status: 'ready', overview });
    await render(<PlanOverviewScreen />);

    expect(screen.getByRole('header', { name: 'Beginner Strength' })).toBeTruthy();
    expect(screen.getAllByTestId('overview-row')).toHaveLength(2);
    expect(screen.getByRole('header', { name: 'Week 1, this week' })).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Week 2 · Deload' })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Full body A, Monday 14 September, Done' }),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Full body B, Wednesday 16 September, Today' }),
    ).toBeTruthy();
    // The full meter (FR-8.3).
    expect(screen.getByText('17% · adherence 100%')).toBeTruthy();
    expect(screen.getByText('1 of 6 workouts done')).toBeTruthy();
  });

  it('opens Workout detail from a cell', async () => {
    jest.mocked(usePlanOverview).mockReturnValue({ status: 'ready', overview });
    await render(<PlanOverviewScreen />);

    await fireEvent.press(
      screen.getByRole('button', { name: 'Full body B, Monday 21 September, Upcoming' }),
    );
    expect(mockRouter.push).toHaveBeenCalledWith('/workout/d1');
  });

  it('FR-4.13: lists schedule changes newest first, with Undo on the latest (C-3)', async () => {
    // Early morning UTC, so the same calendar day from Auckland to New York.
    const rows: ScheduleHistoryRow[] = [
      {
        id: 'c2',
        summary: 'Moved Full body B from Tue 22 Sep to Wed 23 Sep',
        createdAt: '2026-09-16T05:00:00.000Z',
        undone: false,
        undo: { available: true },
      },
      {
        id: 'c1',
        summary: 'Pushed back 1 day from Wed 16 Sep',
        createdAt: '2026-09-14T05:00:00.000Z',
        undone: true,
        undo: null,
      },
    ];
    jest.mocked(useScheduleHistory).mockReturnValue({ status: 'ready', rows });
    jest.mocked(usePlanOverview).mockReturnValue({ status: 'ready', overview });
    schedule.undo.mockResolvedValueOnce({
      ok: false,
      message: 'Only the latest change can be undone.',
    });
    await render(<PlanOverviewScreen />);

    expect(screen.getByRole('header', { name: 'Schedule history' })).toBeTruthy();
    expect(screen.getAllByTestId('schedule-change')).toHaveLength(2);
    expect(
      screen.getByLabelText(
        'Moved Full body B from Tue 22 Sep to Wed 23 Sep, changed Wednesday 16 September',
      ),
    ).toBeTruthy();
    expect(
      screen.getByLabelText(
        'Pushed back 1 day from Wed 16 Sep, changed Monday 14 September, undone',
      ),
    ).toBeTruthy();
    expect(screen.getByText('Mon 14 Sep · Undone')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Undo/ })).toHaveLength(1);

    await fireEvent.press(
      screen.getByRole('button', { name: 'Undo: Moved Full body B from Tue 22 Sep to Wed 23 Sep' }),
    );
    expect(schedule.undo).toHaveBeenCalledWith('c2');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Only the latest change can be undone.',
    );
  });

  it('says why the latest change can’t be undone, and when there are none', async () => {
    jest.mocked(usePlanOverview).mockReturnValue({ status: 'ready', overview });
    const { rerender } = await render(<PlanOverviewScreen />);
    expect(screen.getByText(/^No changes yet/)).toBeTruthy();

    const why = 'A workout it moved has been done or skipped since, so it can’t be undone.';
    jest.mocked(useScheduleHistory).mockReturnValue({
      status: 'ready',
      rows: [
        {
          id: 'c1',
          summary: 'Pushed back 1 day from Wed 16 Sep',
          createdAt: '2026-09-14T05:00:00.000Z',
          undone: false,
          undo: { available: false, why },
        },
      ],
    });
    await rerender(<PlanOverviewScreen />);
    expect(screen.getByText(why)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull();
  });

  it('AC-17 Cycle lock: shows the 1RMs read-only, with the lock note', async () => {
    jest.mocked(usePlanOverview).mockReturnValue({ status: 'ready', overview });
    jest.mocked(usePlanOneRms).mockReturnValueOnce({
      status: 'ready',
      oneRms: {
        unit: 'kg',
        lock: 'this_cycle',
        note: 'Locked until the end of this cycle. You’ll be able to update it in the Cycle Review.',
        skills: [{ skillId: 'sq', name: 'Back squat', oneRmKg: 110, tmKg: 99 }],
      },
    });
    await render(<PlanOverviewScreen />);
    expect(screen.getByRole('header', { name: '1RM & training max' })).toBeTruthy();
    expect(screen.getByLabelText('Back squat: 1RM 110 kg, training max 99 kg')).toBeTruthy();
    expect(screen.getByText(/Locked until the end of this cycle/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /1RM/ })).toBeNull();
  });

  it('AC-68 Ending a plan early: offers Review now or End without reviewing', async () => {
    const end = jest.fn().mockResolvedValue({ ok: true });
    jest.mocked(useEndPlan).mockReturnValue({ end, busy: false });
    jest.mocked(usePlanOverview).mockReturnValue({ status: 'ready', overview });
    jest.mocked(usePlanEnding).mockReturnValue({
      status: 'ready',
      plan: {
        planId: 'plan',
        name: 'Beginner Strength',
        running: true,
        pendingReviewId: 'r2',
        sessionInProgress: false,
      },
    });
    await render(<PlanOverviewScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'End plan' }));
    expect(screen.getByRole('header', { name: 'End Beginner Strength?' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Review now' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/review/r2?ending=1');
    expect(end).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'End plan' }));
    await fireEvent.press(screen.getByRole('button', { name: 'End without reviewing' }));
    // This file's route mock gives every screen the id "pw1".
    expect(end).toHaveBeenCalledWith('pw1');
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/plan/pw1/summary'));
    jest.mocked(usePlanEnding).mockReturnValue({ status: 'ready', plan: null });
  });

  it('ends a plan with no review waiting after one confirmation', async () => {
    const end = jest.fn().mockResolvedValue({ ok: true });
    jest.mocked(useEndPlan).mockReturnValue({ end, busy: false });
    jest.mocked(usePlanOverview).mockReturnValue({ status: 'ready', overview });
    jest.mocked(usePlanEnding).mockReturnValue({
      status: 'ready',
      plan: {
        planId: 'plan',
        name: 'Beginner Strength',
        running: true,
        pendingReviewId: null,
        sessionInProgress: false,
      },
    });
    await render(<PlanOverviewScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'End plan' }));
    expect(
      screen.getByText(
        'Workouts from today on will be marked as not done. Your history and PRs are kept.',
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Review now' })).toBeNull();
    const buttons = screen.getAllByRole('button', { name: 'End plan' });
    await fireEvent.press(buttons.at(-1)!);
    expect(end).toHaveBeenCalledWith('pw1');
    jest.mocked(usePlanEnding).mockReturnValue({ status: 'ready', plan: null });
  });

  it('says why a plan can’t end while one of its workouts is in progress, before any review', async () => {
    jest.mocked(usePlanOverview).mockReturnValue({ status: 'ready', overview });
    jest.mocked(usePlanEnding).mockReturnValue({
      status: 'ready',
      plan: {
        planId: 'plan',
        name: 'Beginner Strength',
        running: true,
        pendingReviewId: 'r2',
        sessionInProgress: true,
      },
    });
    await render(<PlanOverviewScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'End plan' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Finish or discard the workout in progress first.',
    );
    expect(screen.queryByRole('button', { name: 'Review now' })).toBeNull();
    jest.mocked(usePlanEnding).mockReturnValue({ status: 'ready', plan: null });
  });

  it('says so when the plan has gone', async () => {
    jest.mocked(usePlanOverview).mockReturnValue({ status: 'ready', overview: null });
    await render(<PlanOverviewScreen />);
    expect(screen.getByRole('alert')).toHaveTextContent('This plan no longer exists.');
  });
});
