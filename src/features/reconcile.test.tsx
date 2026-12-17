// When reconcile runs (DESIGN §2.5): at launch, on return to the foreground and at local midnight,
// each time followed by the workout reminder (§2.6). A failed run is dropped; the next one repairs.
import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import type { Db } from '@/data/db';
import type { LiveDb } from '@/data/live';
import { DatabaseProvider } from '@/features/database';
import { now } from '@/services/clock';
import { reconcile } from '@/services/reconcile';

import { msToMidnight, reconcileNow, useReconcile } from './reconcile';
import { syncWorkoutReminder } from './reminder';

jest.mock('@/services/reconcile', () => ({ reconcile: jest.fn(async () => ({ ok: true })) }));
jest.mock('./reminder', () => ({ syncWorkoutReminder: jest.fn(async () => null) }));
jest.mock('@/services/clock', () => ({
  now: jest.fn(),
  today: () => '2026-09-14',
  localTime: () => '23:59',
}));
jest.mock('@/features/serviceContext', () => ({
  serviceContext: () => ({
    today: '2026-09-14',
    now: '2026-09-14T22:59:00.000Z',
    newId: () => 'id',
  }),
}));

const db = { name: 'db' } as unknown as Db;
const live = { db, subscribe: () => () => {} } as unknown as LiveDb;
const wrapper = ({ children }: { children: ReactNode }) => (
  <DatabaseProvider value={live}>{children}</DatabaseProvider>
);

beforeEach(() => {
  jest.clearAllMocks();
  // One minute to midnight on Monday 14 September, in the device's own zone.
  jest.mocked(now).mockReturnValue(new Date(2026, 8, 14, 23, 59, 0).toISOString());
});

describe('msToMidnight (§2.5)', () => {
  it('waits until a second past the next local midnight', () => {
    expect(msToMidnight(new Date(2026, 8, 14, 23, 59, 0))).toBe(61_000);
    expect(msToMidnight(new Date(2026, 8, 15, 0, 0, 1))).toBe(24 * 60 * 60 * 1000);
  });
});

describe('reconcileNow (§2.5, §2.6)', () => {
  it('reconciles, then reschedules the reminder', async () => {
    await reconcileNow(db);
    expect(reconcile).toHaveBeenCalledWith(db, expect.objectContaining({ today: '2026-09-14' }));
    expect(syncWorkoutReminder).toHaveBeenCalledWith(db);
  });

  it('drops a failed run without throwing', async () => {
    jest.mocked(reconcile).mockRejectedValueOnce(new Error('disk I/O error'));
    await expect(reconcileNow(db)).resolves.toBeUndefined();
    expect(syncWorkoutReminder).not.toHaveBeenCalled();
  });
});

describe('useReconcile (§2.5)', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('runs at launch, on return to the foreground and at midnight', async () => {
    jest.useFakeTimers();
    let onChange: ((state: AppStateStatus) => void) | undefined;
    const remove = jest.fn();
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
      onChange = listener as (state: AppStateStatus) => void;
      return { remove };
    });

    const { unmount } = await renderHook(() => useReconcile(), { wrapper });
    expect(reconcile).toHaveBeenCalledTimes(1);

    await act(async () => onChange?.('background'));
    expect(reconcile).toHaveBeenCalledTimes(1);
    await act(async () => onChange?.('active'));
    expect(reconcile).toHaveBeenCalledTimes(2);

    // A minute and a second later it is past midnight.
    await act(async () => {
      jest.advanceTimersByTime(61_000);
    });
    expect(reconcile).toHaveBeenCalledTimes(3);

    await unmount();
    expect(remove).toHaveBeenCalled();
    await act(async () => {
      jest.advanceTimersByTime(24 * 60 * 60 * 1000);
    });
    expect(reconcile).toHaveBeenCalledTimes(3);
  });
});
