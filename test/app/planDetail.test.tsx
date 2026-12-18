// Plan Detail (DESIGN §7.9; FR-3.3b, FR-3.4, FR-4.5, FR-4.13, FR-4.15, D-48), rendered from
// view-model states with the hooks mocked.
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import PlanDetailScreen from '../../app/plan/[id]/index';
import { useDeletePlan, useUpdatePlanSkill } from '@/features/builderActions';
import { usePlanOneRms } from '@/features/oneRms';
import { usePlanDetail, type PlanDetailView } from '@/features/planDetail';
import { useEndPlan, usePlanEnding } from '@/features/programSummary';
import {
  useScheduleActions,
  useScheduleHistory,
  type ScheduleActions,
  type ScheduleHistoryRow,
} from '@/features/schedule';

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
jest.mock('@/features/planDetail', () => ({ usePlanDetail: jest.fn() }));
jest.mock('@/features/schedule', () => ({
  ...jest.requireActual('@/features/schedule'),
  useScheduleActions: jest.fn(),
  useScheduleScope: jest.fn(() => ({ status: 'loading' })),
  useScheduleHistory: jest.fn(() => ({ status: 'ready', rows: [] })),
}));
jest.mock('@/features/oneRms', () => ({
  usePlanOneRms: jest.fn(() => ({ status: 'ready', oneRms: null })),
}));
jest.mock('@/features/programSummary', () => ({
  ...jest.requireActual('@/features/programSummary'),
  usePlanEnding: jest.fn(() => ({ status: 'ready', plan: null })),
  useEndPlan: jest.fn(() => ({ end: jest.fn(), busy: false })),
}));
jest.mock('@/features/builderActions', () => ({
  ...jest.requireActual('@/features/builderActions'),
  useDeletePlan: jest.fn(),
  useUpdatePlanSkill: jest.fn(),
}));

const schedule: jest.Mocked<ScheduleActions> = {
  doNow: jest.fn(),
  shift: jest.fn().mockResolvedValue({ ok: true }),
  move: jest.fn().mockResolvedValue({ ok: true }),
  skip: jest.fn().mockResolvedValue({ ok: true }),
  undo: jest.fn().mockResolvedValue({ ok: true }),
  busy: false,
};
jest.mocked(useScheduleActions).mockReturnValue(schedule);
const remove = jest.fn();
jest.mocked(useDeletePlan).mockReturnValue({ remove, busy: false });
const update = jest.fn().mockResolvedValue({ ok: true });
jest.mocked(useUpdatePlanSkill).mockReturnValue({ update, busy: false });

beforeEach(() => {
  mockRouter.push.mockClear();
  mockRouter.replace.mockClear();
  jest.mocked(useScheduleHistory).mockReturnValue({ status: 'ready', rows: [] });
  jest.mocked(usePlanOneRms).mockReturnValue({ status: 'ready', oneRms: null });
  jest.mocked(usePlanEnding).mockReturnValue({ status: 'ready', plan: null });
});

const detail: PlanDetailView = {
  planId: 'plan',
  name: 'Beginner Strength',
  status: 'active',
  statusLabel: 'Active',
  ribbon: [
    { name: 'Block 1', type: 'training', weeks: 6 },
    { name: 'Deload', type: 'deload', weeks: 1 },
  ],
  progress: {
    currentWeek: 1,
    totalWeeks: 7,
    pctSessions: 1 / 6,
    adherence: 1,
    completed: 1,
    total: 6,
  },
  phases: [
    {
      id: 'p1',
      name: 'Block 1',
      type: 'training',
      summary: 'Weeks 1–6 · 2-week cycle · Review every cycle',
    },
    { id: 'p2', name: 'Deload', type: 'deload', summary: 'Week 7 · Deload' },
  ],
  running: true,
  ended: false,
  shiftFromWorkoutId: 'pw2',
};

describe('Plan Detail (§7.9)', () => {
  it('shows the header, the phases that open the builder, and the schedule actions', async () => {
    jest.mocked(usePlanDetail).mockReturnValue({ status: 'ready', plan: detail });
    await render(<PlanDetailScreen />);
    expect(screen.getByRole('header', { name: 'Beginner Strength' })).toBeTruthy();
    expect(screen.getByLabelText('Status: Active')).toBeTruthy();
    expect(screen.getByText('1 of 6 workouts done')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Deload, Week 7 · Deload' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/plan/plan/builder');
    expect(screen.getByRole('button', { name: 'Push back' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pull forward' })).toBeTruthy();
  });

  it('shows an ended plan’s phases without links to the builder', async () => {
    jest.mocked(usePlanDetail).mockReturnValue({
      status: 'ready',
      plan: {
        ...detail,
        status: 'completed',
        statusLabel: 'Completed',
        running: false,
        ended: true,
        shiftFromWorkoutId: null,
      },
    });
    await render(<PlanDetailScreen />);
    expect(screen.queryByRole('button', { name: /Block 1/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit plan' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Push back' })).toBeNull();
  });

  it('FR-3.3b: changes a 1RM before the first workout', async () => {
    jest.mocked(usePlanDetail).mockReturnValue({ status: 'ready', plan: detail });
    jest.mocked(usePlanOneRms).mockReturnValue({
      status: 'ready',
      oneRms: {
        unit: 'kg',
        lock: 'open',
        note: 'You can change these until you log your first workout, then at each Cycle Review.',
        skills: [
          {
            skillId: 'sq',
            name: 'Back squat',
            oneRmKg: 110,
            tmKg: 99,
            tmPercent: 0.9,
            editable: true,
            increment: 2.5,
          },
          {
            skillId: 'dl',
            name: 'Deadlift',
            oneRmKg: null,
            tmKg: null,
            tmPercent: 0.9,
            editable: true,
            increment: 2.5,
          },
        ],
      },
    });
    await render(<PlanDetailScreen />);
    expect(screen.getByRole('button', { name: 'Deadlift: 1RM Not set. Set 1RM' })).toBeTruthy();
    await fireEvent.press(
      screen.getByRole('button', {
        name: 'Back squat: 1RM 110 kg, training max 99 kg. Change 1RM',
      }),
    );
    await fireEvent.press(screen.getByRole('button', { name: '5' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(update).toHaveBeenCalledWith('sq', { oneRmKg: 5 });
  });

  it('FR-4.16, D-48: deletes the plan after a confirmation, keeping history, and says why it can’t', async () => {
    jest.mocked(usePlanDetail).mockReturnValue({ status: 'ready', plan: detail });
    remove.mockResolvedValueOnce({ ok: true });
    await render(<PlanDetailScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Delete plan' }));
    expect(screen.getByRole('header', { name: 'Delete Beginner Strength?' })).toBeTruthy();
    expect(screen.getByText('Your history and PRs are kept.')).toBeTruthy();
    await fireEvent.press(screen.getAllByRole('button', { name: 'Delete plan' }).at(-1)!);
    expect(remove).toHaveBeenCalledWith('plan');
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/plans'));

    remove.mockResolvedValueOnce({
      ok: false,
      message: 'Finish or discard the workout in progress first.',
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Delete plan' }));
    await fireEvent.press(screen.getAllByRole('button', { name: 'Delete plan' }).at(-1)!);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Finish or discard the workout in progress first.',
    );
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
    jest.mocked(usePlanDetail).mockReturnValue({ status: 'ready', plan: detail });
    schedule.undo.mockResolvedValueOnce({
      ok: false,
      message: 'Only the latest change can be undone.',
    });
    await render(<PlanDetailScreen />);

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
    jest.mocked(usePlanDetail).mockReturnValue({ status: 'ready', plan: detail });
    const { rerender } = await render(<PlanDetailScreen />);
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
    await rerender(<PlanDetailScreen />);
    expect(screen.getByText(why)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull();
  });

  it('AC-17 Cycle lock: shows the 1RMs read-only, with the lock note', async () => {
    jest.mocked(usePlanDetail).mockReturnValue({ status: 'ready', plan: detail });
    jest.mocked(usePlanOneRms).mockReturnValueOnce({
      status: 'ready',
      oneRms: {
        unit: 'kg',
        lock: 'this_cycle',
        note: 'Locked until the end of this cycle. You’ll be able to update it in the Cycle Review.',
        skills: [
          {
            skillId: 'sq',
            name: 'Back squat',
            oneRmKg: 110,
            tmKg: 99,
            tmPercent: 0.9,
            editable: false,
            increment: 2.5,
          },
        ],
      },
    });
    await render(<PlanDetailScreen />);
    expect(screen.getByRole('header', { name: '1RM & training max' })).toBeTruthy();
    expect(screen.getByLabelText('Back squat: 1RM 110 kg, training max 99 kg')).toBeTruthy();
    expect(screen.getByText(/Locked until the end of this cycle/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /1RM/ })).toBeNull();
  });

  it('AC-68 Ending a plan early: offers Review now or End without reviewing', async () => {
    const end = jest.fn().mockResolvedValue({ ok: true });
    jest.mocked(useEndPlan).mockReturnValue({ end, busy: false });
    jest.mocked(usePlanDetail).mockReturnValue({ status: 'ready', plan: detail });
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
    await render(<PlanDetailScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'End plan' }));
    expect(screen.getByRole('header', { name: 'End Beginner Strength?' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Review now' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/review/r2?ending=1');
    expect(end).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'End plan' }));
    await fireEvent.press(screen.getByRole('button', { name: 'End without reviewing' }));
    expect(end).toHaveBeenCalledWith('plan');
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/plan/plan/summary'));
    jest.mocked(usePlanEnding).mockReturnValue({ status: 'ready', plan: null });
  });

  it('ends a plan with no review waiting after one confirmation', async () => {
    const end = jest.fn().mockResolvedValue({ ok: true });
    jest.mocked(useEndPlan).mockReturnValue({ end, busy: false });
    jest.mocked(usePlanDetail).mockReturnValue({ status: 'ready', plan: detail });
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
    await render(<PlanDetailScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'End plan' }));
    expect(
      screen.getByText(
        'Workouts from today on will be marked as not done. Your history and PRs are kept.',
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Review now' })).toBeNull();
    const buttons = screen.getAllByRole('button', { name: 'End plan' });
    await fireEvent.press(buttons.at(-1)!);
    expect(end).toHaveBeenCalledWith('plan');
    jest.mocked(usePlanEnding).mockReturnValue({ status: 'ready', plan: null });
  });

  it('says why a plan can’t end while one of its workouts is in progress, before any review', async () => {
    jest.mocked(usePlanDetail).mockReturnValue({ status: 'ready', plan: detail });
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
    await render(<PlanDetailScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'End plan' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Finish or discard the workout in progress first.',
    );
    expect(screen.queryByRole('button', { name: 'Review now' })).toBeNull();
    jest.mocked(usePlanEnding).mockReturnValue({ status: 'ready', plan: null });
  });

  it('says so when the plan has gone', async () => {
    jest.mocked(usePlanDetail).mockReturnValue({ status: 'ready', plan: null });
    await render(<PlanDetailScreen />);
    expect(screen.getByRole('alert')).toHaveTextContent('This plan no longer exists.');
  });
});
