// When reconcile runs (DESIGN §2.5): on app start, on return to the foreground, and at local
// midnight while the app is open. The workout reminder is rescheduled after it (§2.6).
import { useEffect } from 'react';
import { AppState } from 'react-native';

import type { Db } from '@/data/db';
import { now } from '@/services/clock';
import { reconcile } from '@/services/reconcile';

import { useDb } from './database';
import { syncWorkoutReminder } from './reminder';
import { serviceContext } from './serviceContext';

/** Reconcile, then the reminder. Errors are swallowed: the next trigger tries again. */
export async function reconcileNow(db: Db): Promise<void> {
  try {
    await reconcile(db, serviceContext());
    await syncWorkoutReminder(db);
  } catch {
    // Nothing to show: a failed run leaves the last state, and the next one repairs it.
  }
}

/** Milliseconds until the next local midnight, plus a second so the date has turned. */
export function msToMidnight(at: Date): number {
  const next = new Date(at.getFullYear(), at.getMonth(), at.getDate() + 1, 0, 0, 1);
  return next.getTime() - at.getTime();
}

export function useReconcile(): void {
  const db = useDb();
  useEffect(() => {
    let midnight: ReturnType<typeof setTimeout> | undefined;
    const arm = () => {
      clearTimeout(midnight);
      midnight = setTimeout(
        () => {
          void reconcileNow(db);
          arm();
        },
        msToMidnight(new Date(now())),
      );
    };
    void reconcileNow(db);
    arm();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      void reconcileNow(db);
      arm(); // a timer can drift or be dropped while the app is in the background
    });
    return () => {
      clearTimeout(midnight);
      subscription.remove();
    };
  }, [db]);
}
