// The Today screen (FR-7.1–7.8, FR-4.14, DESIGN §7.2, C-14), rendered from view-model states.
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import TodayScreen from '../../app/(tabs)/index';
import { useBackupReminder, useExport } from '@/features/backup';
import { takeLaunchReopen } from '@/features/launch';
import { useSamplePlan } from '@/features/samplePlan';
import {
  useScheduleActions,
  useScheduleScope,
  type ScheduleActions,
  type ScheduleScopeView,
} from '@/features/schedule';
import { usePendingReview } from '@/features/reviews';
import { useStartWorkout, useToday, type TodayPlanView, type TodayView } from '@/features/today';

const mockPush = jest.fn();
const mockDismissTip = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (href: string) => mockPush(href) } }));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native');
  return { SafeAreaView: View };
});
jest.mock('@/features/schedule', () => ({
  ...jest.requireActual('@/features/schedule'),
  useScheduleActions: jest.fn(),
  useScheduleScope: jest.fn(),
}));
jest.mock('@/features/today', () => ({
  DELOAD_TIP: 'tip_first_deload',
  useToday: jest.fn(),
  useStartWorkout: jest.fn(),
}));
jest.mock('@/features/backup', () => ({ useBackupReminder: jest.fn(), useExport: jest.fn() }));
jest.mock('@/features/tips', () => ({ useDismissTip: () => mockDismissTip }));
const mockCreate = jest.fn(async (): Promise<string | null> => 'new-plan');
jest.mock('@/features/builderActions', () => ({
  useCreatePlan: () => ({ create: mockCreate, busy: false }),
}));
jest.mock('@/features/samplePlan', () => ({ useSamplePlan: jest.fn() }));
jest.mock('@/features/launch', () => ({ takeLaunchReopen: jest.fn(() => false) }));
jest.mock('@/features/reviews', () => ({
  usePendingReview: jest.fn(() => ({ status: 'ready', review: null })),
}));

const exportData = jest.fn();
const dismissBackup = jest.fn();
jest.mocked(useExport).mockReturnValue({ exportData, exporting: false });
jest.mocked(useBackupReminder).mockReturnValue({ due: false, dismiss: dismissBackup });
const load = jest.fn(async () => {});
const start = jest.fn();
const startAdHoc = jest.fn();
jest.mocked(useStartWorkout).mockReturnValue({ start, startAdHoc, starting: false });
jest.mocked(useSamplePlan).mockReturnValue({ load, loading: false });
const show = (view: TodayView) => jest.mocked(useToday).mockReturnValue(view);
const schedule: jest.Mocked<ScheduleActions> = {
  doNow: jest.fn(),
  shift: jest.fn().mockResolvedValue({ ok: true }),
  move: jest.fn().mockResolvedValue({ ok: true }),
  skip: jest.fn().mockResolvedValue({ ok: true }),
  undo: jest.fn().mockResolvedValue({ ok: true }),
  busy: false,
};
jest.mocked(useScheduleActions).mockReturnValue(schedule);
/** The sheets' read: today's workout on Wednesday 16 September, and nothing else. */
const scope: ScheduleScopeView = {
  today: '2026-09-16',
  workoutId: 'pw1',
  name: 'Full body A',
  date: '2026-09-16',
  workouts: [
    {
      id: 'pw1',
      planId: 'plan',
      phaseId: 'p',
      cycleGroupId: 'p',
      cycleWorkoutId: 'A',
      cycleSlotId: null,
      phaseCycleIndex: 1,
      weekIndex: 1,
      scheduledDate: '2026-09-16',
      status: 'upcoming',
      sessionId: null,
      skippedAt: null,
    },
  ],
  names: new Map([['A', 'Full body A']]),
  sortOrder: new Map(),
};
jest.mocked(useScheduleScope).mockReturnValue({ status: 'ready', scope });

const plan: TodayPlanView = {
  planId: 'plan',
  header: 'Block 2 · Cycle 4 · Week 9 of 13',
  ribbon: [
    { name: 'Block 1', type: 'training', weeks: 6 },
    { name: 'Deload', type: 'deload', weeks: 1 },
    { name: 'Block 2', type: 'training', weeks: 6 },
  ],
  currentWeek: 9,
  progress: { currentWeek: 9, totalWeeks: 13, pctSessions: 0.62, adherence: 0.96 },
  week: [
    { date: '2026-09-14', status: 'completed' },
    { date: '2026-09-15', status: 'rest' },
    { date: '2026-09-16', status: 'today' },
    { date: '2026-09-17', status: 'rest' },
    { date: '2026-09-18', status: 'upcoming' },
    { date: '2026-09-19', status: 'rest' },
    { date: '2026-09-20', status: 'rest' },
  ],
  startsOn: null,
  deloadTip: false,
};

const workout: Extract<TodayView, { status: 'ready' }> = {
  status: 'ready',
  today: '2026-09-16',
  unit: 'kg',
  plan,
  inProgress: null,
  missed: [],
  ended: false,
  unplanned: [],
  card: {
    kind: 'workout',
    workoutId: 'pw1',
    name: 'Full body A',
    durationMin: 55,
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
      {
        exerciseId: 'e2',
        name: 'Plank',
        sets: 3,
        groups: [
          {
            sets: 3,
            target: { seconds: 45 },
            load: null,
            rpe: null,
            topSet: false,
            increased: false,
          },
        ],
        restSec: 60,
        inSuperset: false,
      },
    ],
  },
};

beforeEach(() => mockPush.mockClear());

describe('Today screen (§7.2)', () => {
  it('shows today’s workout: name, plan position, exercises and duration (FR-7.2)', async () => {
    show(workout);
    await render(<TodayScreen />);

    expect(screen.getByRole('header', { name: 'Today' })).toBeTruthy();
    expect(screen.getByText('Block 2 · Cycle 4 · Week 9 of 13')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Full body A' })).toBeTruthy();
    expect(screen.getByLabelText('About 55 minutes')).toHaveTextContent('~55 min');
    expect(
      screen.getByLabelText('Squat, 5 sets of 5 reps, at RPE 7 to 8, 90 kilograms'),
    ).toBeTruthy();
    expect(screen.getByText('@ RPE 7–8')).toBeTruthy();
    expect(screen.getByLabelText('Plank, 3 sets of 45 seconds')).toBeTruthy();
  });

  it('shows the ribbon, the compact progress meter and the week strip (FR-7.7)', async () => {
    show(workout);
    await render(<TodayScreen />);

    expect(screen.getByLabelText('Phase 3 of 3, Block 2, week 9 of 13')).toBeTruthy();
    expect(screen.getByText('62% · adherence 96%')).toBeTruthy();
    expect(screen.getAllByTestId('week-strip-day')).toHaveLength(7);
  });

  it('starts the workout from the bottom bar and opens the session (FR-7.3, FR-9.1)', async () => {
    start.mockResolvedValue({ ok: true, sessionId: 's1' });
    show(workout);
    await render(<TodayScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Start workout' }));
    expect(start).toHaveBeenCalledWith('pw1');
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/session/s1'));
  });

  it('says in plain words why a workout could not start', async () => {
    start.mockResolvedValue({ ok: false, message: 'This workout isn’t scheduled for today.' });
    show(workout);
    await render(<TodayScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Start workout' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/isn’t scheduled for today/);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('offers Resume for a workout in progress, with when it started (§7.2, FR-9.10)', async () => {
    const startedAt = new Date(2026, 8, 16, 18, 2).toISOString();
    show({
      ...workout,
      card: { ...workout.card, kind: 'in_progress' },
      inProgress: { sessionId: 's1', name: 'Full body A', startedAt },
    } as TodayView);
    await render(<TodayScreen />);

    expect(screen.getByText('Workout in progress, started 18:02')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start workout' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Resume' }));
    expect(mockPush).toHaveBeenCalledWith('/session/s1');
  });

  it('shows an ad-hoc workout in progress in place of the main card (FR-9.13)', async () => {
    show({
      ...workout,
      inProgress: { sessionId: 's2', name: 'Workout', startedAt: '2026-09-16T08:00:00.000Z' },
    });
    await render(<TodayScreen />);

    expect(screen.getByRole('header', { name: 'Workout' })).toBeTruthy();
    expect(screen.queryByRole('header', { name: 'Full body A' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Resume' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Log a workout without a plan' })).toBeNull();
  });

  it('logs a workout without a plan (FR-9.13)', async () => {
    startAdHoc.mockResolvedValue({ ok: true, sessionId: 's3' });
    show({
      status: 'ready',
      today: '2026-09-16',
      unit: 'kg',
      plan: null,
      card: { kind: 'no_plan' },
      inProgress: null,
      missed: [],
      ended: false,
      unplanned: [],
    });
    await render(<TodayScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Log a workout without a plan' }));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/session/s3'));
  });

  it('keeps a finished workout without a plan on Today, and opens it (FR-9.13)', async () => {
    show({ ...workout, unplanned: [{ sessionId: 's4', name: 'Workout', durationMin: 30 }] });
    await render(<TodayScreen />);
    expect(screen.getByText('30 min')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: /Workout done/ }));
    expect(mockPush).toHaveBeenCalledWith('/history/s4');
  });

  it('says when the plan starts, rather than calling the days before it rest days', async () => {
    show({
      ...workout,
      today: '2026-09-15',
      plan: { ...plan, startsOn: '2026-09-16' },
      card: { kind: 'rest', next: { name: 'Full body A', date: '2026-09-16' } },
    });
    await render(<TodayScreen />);
    expect(screen.getByText('Your plan starts Wed 16 Sep')).toBeTruthy();
    expect(screen.getByText('First: Full body A, Wed 16 Sep')).toBeTruthy();
    expect(screen.queryByText('Rest day')).toBeNull();
    expect(screen.getByLabelText(/Tuesday.*before your plan starts/)).toBeTruthy();
    expect(screen.getByLabelText(/Thursday.*rest day/)).toBeTruthy();
  });

  it('says when it is a rest day, with the next workout and its date (FR-7.4)', async () => {
    show({
      ...workout,
      card: { kind: 'rest', next: { name: 'Full body B', date: '2026-09-16' } },
    } as TodayView);
    await render(<TodayScreen />);

    expect(screen.getByRole('header', { name: 'Rest day' })).toBeTruthy();
    expect(screen.getByText('Next: Full body B, Wed 16 Sep')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start workout' })).toBeNull();
  });

  it('says when the plan has no workouts left', async () => {
    show({ ...workout, card: { kind: 'rest', next: null } } as TodayView);
    await render(<TodayScreen />);
    expect(screen.getByText('No more workouts in this plan.')).toBeTruthy();
  });

  it('shows today’s workout as done, with its figures and PRs, once completed (FR-7.5, FR-10.2)', async () => {
    show({
      ...workout,
      card: {
        kind: 'completed',
        workoutId: 'pw1',
        name: 'Full body A',
        session: {
          sessionId: 's1',
          durationMin: 52,
          setsCompleted: 16,
          volumeKg: 6062.5,
          prs: {
            prs: [
              {
                id: 'p1',
                skillId: 'skill_bench_press',
                skillName: 'Bench press',
                type: 'heaviest',
                value: 82.5,
                contextWeightKg: null,
                perSide: false,
                achievedAt: '2026-09-16T18:10:00.000Z',
                day: '2026-09-16',
                sessionId: 's1',
              },
            ],
            firstLog: [],
          },
        },
      },
    });
    await render(<TodayScreen />);

    expect(screen.getByLabelText('Done')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Full body A' })).toBeTruthy();
    expect(screen.getByText('52 min · 16 sets · 6,063 kg')).toBeTruthy();
    expect(screen.getByRole('header', { name: '1 new PR' })).toBeTruthy();
    expect(screen.getByLabelText('Bench press, heaviest, 82.5 kilograms')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start workout' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'View session' }));
    expect(mockPush).toHaveBeenCalledWith('/history/s1');
  });

  it('shows the no-plan empty state with both actions (FR-7.8)', async () => {
    show({
      status: 'ready',
      today: '2026-09-16',
      unit: 'kg',
      plan: null,
      card: { kind: 'no_plan' },
      inProgress: null,
      missed: [],
      ended: false,
      unplanned: [],
    });
    await render(<TodayScreen />);

    expect(screen.getByText('No plan yet. Pick a ready-made plan or build your own.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Browse templates' }));
    expect(mockPush).toHaveBeenCalledWith('/plans');
    // FR-2.4: straight into the builder, not to the Plans tab to ask again.
    await fireEvent.press(screen.getByRole('button', { name: 'Build a plan' }));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/plan/new-plan/builder'));
  });

  it('offers the sample plan in development builds only', async () => {
    show({
      status: 'ready',
      today: '2026-09-16',
      unit: 'kg',
      plan: null,
      card: { kind: 'no_plan' },
      inProgress: null,
      missed: [],
      ended: false,
      unplanned: [],
    });
    await render(<TodayScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Load sample plan (dev)' }));
    expect(load).toHaveBeenCalled();
  });

  it('shows the blocking error if Today cannot be read', async () => {
    show({ status: 'failed', error: new Error('no such table: plan') });
    await render(<TodayScreen />);
    expect(screen.getByRole('alert')).toHaveTextContent(/couldn’t load today/i);
  });

  it('renders nothing while loading', async () => {
    show({ status: 'loading' });
    await render(<TodayScreen />);
    expect(screen.queryByRole('header')).toBeNull();
  });
});

describe('§7.1 launch rule 4', () => {
  it('reopens a session left in progress on the first launch render (FR-9.10)', async () => {
    jest.mocked(takeLaunchReopen).mockReturnValueOnce(true);
    show({
      ...workout,
      inProgress: { sessionId: 's9', name: 'Full body A', startedAt: '2026-09-16T08:00:00.000Z' },
    });
    await render(<TodayScreen />);
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/session/s9'));
  });

  it('leaves Today alone after that', async () => {
    show({
      ...workout,
      inProgress: { sessionId: 's9', name: 'Full body A', startedAt: '2026-09-16T08:00:00.000Z' },
    });
    await render(<TodayScreen />);
    expect(mockPush).not.toHaveBeenCalled();
  });
});

describe('AC-6 Missed workout', () => {
  it('shows yesterday’s workout as missed, above today’s, with the three options (FR-7.6, C-14)', async () => {
    schedule.doNow.mockResolvedValue({ ok: true, sessionId: 's5' });
    show({
      ...workout,
      missed: [{ workoutId: 'pw0', name: 'Full body B', date: '2026-09-15' }],
    });
    await render(<TodayScreen />);

    const missed = screen.getByRole('header', {
      name: 'You missed Full body B, Tuesday 15 September',
    });
    expect(missed).toHaveTextContent('You missed Full body B (Tue 15 Sep)');
    expect(screen.getByLabelText('Missed')).toBeTruthy();
    // C-14: the missed card comes before today's workout rather than hiding it.
    const headers = screen
      .getAllByRole('header')
      .map((h) => h.props.accessibilityLabel ?? h.props.children);
    expect(headers.indexOf(missed.props.accessibilityLabel)).toBeLessThan(
      headers.indexOf('Full body A'),
    );

    expect(screen.getByRole('button', { name: 'Move this one only' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Skip Full body B' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Do now and push the rest back' }));
    expect(schedule.doNow).toHaveBeenCalledWith('pw0');
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/session/s5'));
  });
});

describe('Missed workouts and schedule changes on Today (FR-7.6, FR-4.14, §7.2)', () => {
  it('lists the other missed workouts, oldest first, each opening its detail', async () => {
    show({
      ...workout,
      missed: [
        { workoutId: 'pw0', name: 'Full body B', date: '2026-09-11' },
        { workoutId: 'pw9', name: 'Full body A', date: '2026-09-14' },
      ],
    });
    await render(<TodayScreen />);
    expect(screen.getByText('You missed Full body B (Fri 11 Sep)')).toBeTruthy();
    await fireEvent.press(
      screen.getByRole('button', { name: 'Full body A, Monday 14 September, missed' }),
    );
    expect(mockPush).toHaveBeenCalledWith('/workout/pw9');
  });

  it('leaves out Do now while a workout is in progress', async () => {
    show({
      ...workout,
      inProgress: { sessionId: 's9', name: 'Full body A', startedAt: '2026-09-16T08:00:00.000Z' },
      missed: [{ workoutId: 'pw0', name: 'Full body B', date: '2026-09-15' }],
    });
    await render(<TodayScreen />);
    expect(screen.queryByRole('button', { name: 'Do now and push the rest back' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Move this one only' })).toBeTruthy();
  });

  it('says why a missed workout couldn’t be done now', async () => {
    schedule.doNow.mockResolvedValue({
      ok: false,
      message: 'This workout is already done or skipped.',
    });
    show({ ...workout, missed: [{ workoutId: 'pw0', name: 'Full body B', date: '2026-09-15' }] });
    await render(<TodayScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Do now and push the rest back' }));
    expect(await screen.findByText('This workout is already done or skipped.')).toBeTruthy();
  });

  it('offers Move, Skip and Push rest back from today’s workout ⋯ menu', async () => {
    show(workout);
    await render(<TodayScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'More for Full body A' }));
    for (const label of ['Move', 'Skip', 'Push rest back']) {
      expect(screen.getByRole('button', { name: label })).toBeTruthy();
    }
    await fireEvent.press(screen.getByRole('button', { name: 'Skip' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Skip workout' }));
    expect(schedule.skip).toHaveBeenCalledWith('pw1');

    await fireEvent.press(screen.getByRole('button', { name: 'More for Full body A' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Push rest back' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Push back 1 day' }));
    expect(schedule.shift).toHaveBeenCalledWith('pw1', 1);
  });

  it('FR-4.14: says when the plan’s last day has passed, and offers to push the rest back', async () => {
    show({
      ...workout,
      card: { kind: 'rest', next: null },
      missed: [{ workoutId: 'pw1', name: 'Full body A', date: '2026-09-16' }],
      ended: true,
      unplanned: [],
    });
    await render(<TodayScreen />);
    expect(screen.getByRole('header', { name: 'Your plan’s last day has passed.' })).toBeTruthy();
    expect(screen.queryByText('Rest day')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Push rest back' }));
    expect(screen.getByRole('header', { name: 'Shift the plan' })).toBeTruthy();
  });

  it('FR-4.14: Finish plan opens the oldest pending review, which leads to the Final Review', async () => {
    jest.mocked(usePendingReview).mockReturnValueOnce({
      status: 'ready',
      review: { reviewId: 'final', message: 'Your Final Review is ready.' },
    });
    show({
      ...workout,
      card: { kind: 'rest', next: null },
      missed: [{ workoutId: 'pw1', name: 'Full body A', date: '2026-09-16' }],
      ended: true,
      unplanned: [],
    });
    await render(<TodayScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Finish plan' }));
    expect(mockPush).toHaveBeenCalledWith('/review/final');
  });
});

describe('AC-16 Pending review', () => {
  it('shows a banner above the card that opens the oldest pending review (FR-7.2a, AC-50)', async () => {
    jest.mocked(usePendingReview).mockReturnValueOnce({
      status: 'ready',
      review: { reviewId: 'r2', message: 'Your Cycle 2 review is ready.' },
    });
    show(workout);
    await render(<TodayScreen />);
    expect(screen.getByTestId('banner')).toHaveTextContent(/Your Cycle 2 review is ready\./);
    await fireEvent.press(screen.getByRole('button', { name: 'Review' }));
    expect(mockPush).toHaveBeenCalledWith('/review/r2');
  });

  it('shows the banner with no plan, for a plan that finished by itself (FR-4.14)', async () => {
    jest.mocked(usePendingReview).mockReturnValueOnce({
      status: 'ready',
      review: { reviewId: 'final', message: 'Your Final Review is ready.' },
    });
    show({
      status: 'ready',
      today: '2026-09-16',
      unit: 'kg',
      card: { kind: 'no_plan' },
      plan: null,
      inProgress: null,
      missed: [],
      ended: false,
      unplanned: [],
    });
    await render(<TodayScreen />);
    expect(screen.getByText('Your Final Review is ready.')).toBeTruthy();
  });
});

describe('the backup reminder banner (FR-12.8, §7.2)', () => {
  beforeEach(() => {
    show(workout);
    jest.mocked(useBackupReminder).mockReturnValue({ due: true, dismiss: dismissBackup });
  });
  afterEach(() => {
    jest.mocked(useBackupReminder).mockReturnValue({ due: false, dismiss: dismissBackup });
  });

  it('exports, says when that fails, and can be dismissed', async () => {
    exportData.mockResolvedValue({ ok: false, message: 'Your data couldn’t be exported.' });
    await render(<TodayScreen />);
    expect(screen.getByText('Back up your data')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Export' }));
    expect(await screen.findByText('Your data couldn’t be exported.')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Dismiss backup reminder' }));
    expect(dismissBackup).toHaveBeenCalled();
  });

  it('comes after a pending review’s banner', async () => {
    jest.mocked(usePendingReview).mockReturnValueOnce({
      status: 'ready',
      today: '2026-09-16',
      review: { reviewId: 'r1', message: 'Your Cycle 2 review is ready.' },
    } as ReturnType<typeof usePendingReview>);
    await render(<TodayScreen />);
    const banners = screen.getAllByTestId('banner');
    expect(banners).toHaveLength(2);
    expect(banners[0]).toHaveTextContent(/Cycle 2 review/);
    expect(banners[1]).toHaveTextContent(/Back up your data/);
  });
});

describe('the first deload tip (FR-6.2)', () => {
  it('shows until it is dismissed', async () => {
    show({ ...workout, plan: { ...plan, deloadTip: true } });
    await render(<TodayScreen />);
    expect(screen.getByText('Tip: Deload week')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Got it' }));
    expect(mockDismissTip).toHaveBeenCalledWith('tip_first_deload');
  });
});
