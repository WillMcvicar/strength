// The Cycle Review, the Final Review and the Program Summary (FR-3.8, FR-3.9, DESIGN §7.8),
// rendered from view-model states with the hooks mocked. The AC-14 squat: 1RM 110 kg (TM 99 kg),
// a +5 kg rule, cycle 2 done with 6 of 6 sessions.
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import ProgramSummaryScreen from '../../app/plan/[id]/summary';
import ReviewScreen from '../../app/review/[id]';
import type { ProgramSummaryView } from '@/features/programSummary';
import { useProgramSummary } from '@/features/programSummary';
import {
  useReview,
  useReviewActions,
  type ReviewActions,
  type ReviewItemView,
  type ReviewView,
} from '@/features/reviews';

const mockRouter = { back: jest.fn(), push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() };
let mockParams: Record<string, string> = { id: 'r2' };
jest.mock('expo-router', () => ({
  router: {
    back: () => mockRouter.back(),
    push: (href: string) => mockRouter.push(href),
    replace: (href: string) => mockRouter.replace(href),
    dismissTo: (href: string) => mockRouter.dismissTo(href),
    canGoBack: () => true,
  },
  useLocalSearchParams: () => mockParams,
}));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native');
  return { SafeAreaView: View };
});
jest.mock('@/features/reviews', () => ({
  ...jest.requireActual('@/features/reviews'),
  useReview: jest.fn(),
  useReviewActions: jest.fn(),
}));
jest.mock('@/features/programSummary', () => ({ useProgramSummary: jest.fn() }));

const SQUAT: ReviewItemView = {
  skillId: 'sq',
  name: 'Back squat',
  previousOneRmKg: 110,
  suggestedOneRmKg: 115,
  tmPercent: 0.9,
  source: '+5 kg rule',
  estimateNote: null,
  reference: 'For reference: heaviest single —, best est. 1RM —',
  decision: null,
  confirmedOneRmKg: null,
};
const REVIEW: ReviewView = {
  id: 'r2',
  planId: 'plan',
  kind: 'cycle',
  status: 'pending',
  title: 'Well done — Cycle 2 complete!',
  summary: '6 of 6 sessions',
  mostlyMissed: false,
  showTip: false,
  isOldest: true,
  unit: 'kg',
  increment: 2.5,
  items: [SQUAT],
};

let actions: jest.Mocked<ReviewActions>;
const show = (over: Partial<ReviewView> = {}) =>
  jest.mocked(useReview).mockReturnValue({ status: 'ready', review: { ...REVIEW, ...over } });

beforeEach(() => {
  mockParams = { id: 'r2' };
  for (const fn of Object.values(mockRouter)) fn.mockClear();
  actions = {
    complete: jest.fn().mockResolvedValue({ ok: true, next: { to: 'today' } }),
    dismissTip: jest.fn(async () => {}),
    busy: false,
  };
  jest.mocked(useReviewActions).mockReturnValue(actions);
});

/** Types a value on the ✎ sheet's keypad and saves it. */
async function enter(value: string) {
  await fireEvent.press(screen.getByRole('button', { name: 'Set a different Back squat 1RM' }));
  for (const key of value) {
    await fireEvent.press(screen.getByLabelText(key === '.' ? 'Decimal point' : key));
  }
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
}

describe('AC-14 Cycle Review: increase', () => {
  it('shows "Well done — Cycle 2 complete!" with 115 kg (TM 103.5), and Increase all confirms it', async () => {
    show();
    await render(<ReviewScreen />);
    expect(screen.getByRole('header', { name: 'Well done — Cycle 2 complete!' })).toBeTruthy();
    expect(screen.getByText('6 of 6 sessions')).toBeTruthy();
    expect(screen.getByText('1RM 110 → 115 kg')).toBeTruthy();
    expect(screen.getByText('TM 99 → 103.5 kg')).toBeTruthy();
    expect(screen.getByText('+5 kg rule')).toBeTruthy();
    expect(screen.getByText('For reference: heaviest single —, best est. 1RM —')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Accept 115 kg for Back squat' })).toBeSelected();

    await fireEvent.press(screen.getByRole('button', { name: 'Increase all' }));
    expect(actions.complete).toHaveBeenCalledWith('r2', { sq: { decision: 'accepted' } }, false);
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
  });
});

describe('AC-14b Cycle Review: keep current', () => {
  it('"Keep all current" keeps every 1RM', async () => {
    show({ summary: '2 of 6 sessions' });
    await render(<ReviewScreen />);
    expect(screen.getByText('2 of 6 sessions')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Keep all current' }));
    expect(actions.complete).toHaveBeenCalledWith('r2', { sq: { decision: 'kept' } }, false);
  });

  it('keeps one skill when its Keep is chosen, and the button then confirms the choices', async () => {
    show();
    await render(<ReviewScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Keep Back squat at 110 kg' }));
    expect(screen.getByText('1RM 110 kg')).toBeTruthy();
    expect(screen.getByText('TM 99 kg')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Confirm 1RMs' }));
    expect(actions.complete).toHaveBeenCalledWith('r2', { sq: { decision: 'kept' } }, false);
  });
});

describe('AC-14c Cycle Review: edit', () => {
  it('shows a TM of 105.75 kg for 117.5 kg, and confirms the edit', async () => {
    show();
    await render(<ReviewScreen />);
    await enter('117.5');
    expect(screen.getByText('1RM 110 → 117.5 kg')).toBeTruthy();
    expect(screen.getByText('TM 99 → 105.75 kg')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Confirm 1RMs' }));
    expect(actions.complete).toHaveBeenCalledWith(
      'r2',
      { sq: { decision: 'edited', oneRmKg: 117.5 } },
      false,
    );
  });

  it('confirms a value below the current 1RM first (FR-3.8)', async () => {
    show();
    await render(<ReviewScreen />);
    await enter('105');
    expect(
      screen.getByRole('header', { name: 'Lower your back squat 1RM to 105 kg?' }),
    ).toBeTruthy();
    expect(screen.getByText('Loads from the next cycle will drop.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Lower to 105 kg' }));
    expect(screen.getByText('1RM 110 → 105 kg')).toBeTruthy();

    // Cancelling leaves the choice as it was.
    await enter('100');
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByText('1RM 110 → 105 kg')).toBeTruthy();
  });
});

describe('the review screen (§7.8)', () => {
  it('keeps a pound user’s 1RM when the ✎ sheet is saved unchanged (§3.1)', async () => {
    // 100 kg shows as 220.46 lb, which isn't quite 100 kg again.
    show({
      unit: 'lb',
      increment: 5,
      items: [{ ...SQUAT, previousOneRmKg: 100, suggestedOneRmKg: null }],
    });
    await render(<ReviewScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Set a different Back squat 1RM' }));
    expect(screen.getByLabelText('220.46 lb')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(screen.queryByText(/^Lower your/)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Confirm 1RMs' }));
    expect(actions.complete).toHaveBeenCalledWith('r2', { sq: { decision: 'kept' } }, false);
  });

  it('Later leaves the review pending', async () => {
    show();
    await render(<ReviewScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Later' }));
    expect(mockRouter.back).toHaveBeenCalled();
    expect(actions.complete).not.toHaveBeenCalled();
  });

  it('goes on to the next pending review, keeping "Review now"’s ending (AC-50, AC-68)', async () => {
    mockParams = { id: 'r2', ending: '1' };
    actions.complete.mockResolvedValue({ ok: true, next: { to: 'review', reviewId: 'r3' } });
    show();
    await render(<ReviewScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Increase all' }));
    expect(actions.complete).toHaveBeenCalledWith('r2', expect.anything(), true);
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/review/r3?ending=1'));
  });

  it('AC-24: opens the Program Summary after the Final Review', async () => {
    actions.complete.mockResolvedValue({ ok: true, next: { to: 'summary', planId: 'plan' } });
    show({ kind: 'final', title: 'Program complete!' });
    await render(<ReviewScreen />);
    expect(screen.getByRole('header', { name: 'Program complete!' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Increase all' }));
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/plan/plan/summary'));
  });

  it('shows "No increase suggested" with the estimate, keeping by default (FR-3.5)', async () => {
    show({
      items: [
        {
          ...SQUAT,
          previousOneRmKg: 140,
          suggestedOneRmKg: null,
          source: 'No increase suggested',
          estimateNote: 'Best estimate 135 kg (below 140 kg)',
        },
      ],
    });
    await render(<ReviewScreen />);
    expect(screen.getByText('No increase suggested')).toBeTruthy();
    expect(screen.getByText('Best estimate 135 kg (below 140 kg)')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Accept/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Keep Back squat at 140 kg' })).toBeSelected();
    expect(screen.getByRole('button', { name: 'Set a Back squat 1RM' })).toBeTruthy();
    // Nothing to increase, so the button confirms what's chosen.
    expect(screen.getByRole('button', { name: 'Confirm 1RMs' })).toBeTruthy();
  });

  it('AC-73: says the suggestions don’t allow for a mostly missed cycle', async () => {
    show({ mostlyMissed: true, title: 'Cycle 2 finished', summary: '2 of 6 sessions' });
    await render(<ReviewScreen />);
    expect(screen.getByText(/fewer than half of this cycle’s sessions/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Keep all current' })).toBeTruthy();
  });

  it('shows the first-review tip until "Got it" (FR-6.2)', async () => {
    show({ showTip: true });
    await render(<ReviewScreen />);
    expect(screen.getByText('Tip: Your first cycle review')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Got it' }));
    expect(actions.dismissTip).toHaveBeenCalled();
  });

  it('says why it can’t be completed: an earlier review waits, or the service refused', async () => {
    show({ isOldest: false });
    const { rerender } = await render(<ReviewScreen />);
    expect(screen.getByRole('alert')).toHaveTextContent('Finish your earlier review first.');
    expect(screen.getByRole('button', { name: 'Increase all' })).toBeDisabled();

    actions.complete.mockResolvedValue({ ok: false, message: 'Enter a 1RM above zero.' });
    show();
    await rerender(<ReviewScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Increase all' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a 1RM above zero.');
  });

  it('explains a withdrawn review, and one already done', async () => {
    jest.mocked(useReview).mockReturnValue({ status: 'ready', review: null });
    const { rerender } = await render(<ReviewScreen />);
    expect(screen.getByRole('alert')).toHaveTextContent(/no longer waiting/);
    show({ status: 'completed' });
    await rerender(<ReviewScreen />);
    expect(screen.getByRole('alert')).toHaveTextContent('This review is already done.');
    await fireEvent.press(screen.getByRole('button', { name: 'Back to Today' }));
    expect(mockRouter.back).toHaveBeenCalled();
  });
});

const SUMMARY: ProgramSummaryView = {
  planId: 'plan',
  name: 'Beginner Strength',
  title: 'Program complete',
  sessions: '38 of 39 sessions',
  adherence: 38 / 39,
  prs: [],
  oneRms: [
    { skillId: 'bp', name: 'Bench press', startKg: 80, endKg: 82.5 },
    { skillId: 'sq', name: 'Back squat', startKg: 120, endKg: 125 },
  ],
  unit: 'kg',
};

describe('AC-24 Program Summary', () => {
  it('shows adherence, sessions and each skill’s 1RM start → end', async () => {
    jest.mocked(useProgramSummary).mockReturnValue({ status: 'ready', summary: SUMMARY });
    await render(<ProgramSummaryScreen />);
    expect(screen.getByRole('header', { name: 'Program complete' })).toBeTruthy();
    expect(screen.getByText('38 of 39 sessions · Adherence 97%')).toBeTruthy();
    expect(screen.getByLabelText('Back squat, 120 kg to 125 kg')).toBeTruthy();
    expect(screen.getByText('80 kg → 82.5 kg')).toBeTruthy();
    expect(screen.getByText('No new PRs in this plan.')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Start a new plan' }));
    expect(mockRouter.dismissTo).toHaveBeenCalledWith('/plans');
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    expect(mockRouter.dismissTo).toHaveBeenCalledWith('/');
  });

  it('AC-68: titles a plan ended early "Plan ended", and explains one still running', async () => {
    jest
      .mocked(useProgramSummary)
      .mockReturnValue({ status: 'ready', summary: { ...SUMMARY, title: 'Plan ended' } });
    const { rerender } = await render(<ProgramSummaryScreen />);
    expect(screen.getByRole('header', { name: 'Plan ended' })).toBeTruthy();

    jest.mocked(useProgramSummary).mockReturnValue({ status: 'ready', summary: null });
    await rerender(<ProgramSummaryScreen />);
    expect(screen.getByRole('alert')).toHaveTextContent('This plan hasn’t finished yet.');
  });
});
