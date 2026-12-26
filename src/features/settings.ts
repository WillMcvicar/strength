// Settings (FR-12, DESIGN §7.14): the stored values, and changes to them.
import { useCallback } from 'react';

import {
  DEFAULT_REMINDER_TIME,
  type Settings,
  type SettingsError,
  type SettingsValues,
} from '@/core';
import { MAX_INCREMENT } from '@/core/skills';
import { repositories } from '@/data/repositories';
import { resetTips } from '@/services/resetTips';
import { updateSettings } from '@/services/updateSettings';

import { useDb } from './database';
import type { Outcome } from './backup';
import { allowReminders, syncWorkoutReminder } from './reminder';
import { serviceContext } from './serviceContext';
import { useLiveQuery, type LiveQuery } from './useLiveQuery';

export function useSettings(): LiveQuery<Settings> {
  return useLiveQuery((db) => repositories(db).settings.get(), []);
}

const MESSAGES: Record<SettingsError, string> = {
  bad_rest: 'Pick a rest time between 0:15 and 10:00.',
  bad_increment: `Enter an increment above 0, up to ${MAX_INCREMENT.kg} kg or ${MAX_INCREMENT.lb} lb.`,
  bad_time: 'Pick a time between 00:00 and 23:59.',
};
const FAILED: Outcome = { ok: false, message: 'Your change couldn’t be saved. Try again.' };

export interface SettingsActions {
  save: (values: SettingsValues) => Promise<Outcome>;
  /** Turns the workout reminder on or off, asking to send notifications the first time (§2.6). */
  setReminder: (on: boolean, time: string | null) => Promise<Outcome>;
  resetTips: () => Promise<Outcome>;
}

export function useSettingsActions(): SettingsActions {
  const db = useDb();

  const save = useCallback(
    async (values: SettingsValues): Promise<Outcome> => {
      try {
        const result = await updateSettings(db, values, serviceContext());
        if (!result.ok) return { ok: false, message: MESSAGES[result.reason] };
        if (values.reminderEnabled !== undefined || values.reminderTime !== undefined) {
          await syncWorkoutReminder(db);
        }
        return { ok: true };
      } catch {
        return FAILED;
      }
    },
    [db],
  );

  const setReminder = useCallback(
    async (on: boolean, time: string | null): Promise<Outcome> => {
      if (on && !(await allowReminders())) {
        return {
          ok: false,
          message:
            'Notifications are off for this app. Turn them on in your phone’s settings, then try again.',
        };
      }
      return save({ reminderEnabled: on, reminderTime: time ?? DEFAULT_REMINDER_TIME });
    },
    [save],
  );

  const reset = useCallback(async (): Promise<Outcome> => {
    try {
      await resetTips(db, serviceContext());
      return { ok: true };
    } catch {
      return FAILED;
    }
  }, [db]);

  return { save, setReminder, resetTips: reset };
}
