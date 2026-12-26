// The rules behind Settings (FR-12.2–12.5, FR-12.8, DESIGN §7.14, D-50): what each value may be,
// and when Today shows the backup reminder. Pure: the clock is passed in.
import { MAX_INCREMENT } from './skills';
import type { Settings, Unit } from './types';

/** FR-12.2: the default rest steps by 15 s, from 15 s to 10 minutes. */
export const REST_STEP_SEC = 15;
export const REST_MIN_SEC = 15;
export const REST_MAX_SEC = 600;

/** FR-12.5: the time a reminder starts at until the user changes it. */
export const DEFAULT_REMINDER_TIME = '08:00';

export type SettingsValues = Partial<
  Pick<
    Settings,
    | 'unit'
    | 'defaultRestSec'
    | 'weekStart'
    | 'weightIncrementKg'
    | 'weightIncrementLb'
    | 'reminderEnabled'
    | 'reminderTime'
    | 'restTimerAlerts'
    | 'keepAwake'
    | 'theme'
    | 'tipsEnabled'
  >
>;

export type SettingsError = 'bad_rest' | 'bad_increment' | 'bad_time';

/** The first rule a change breaks, or null when it can be saved. */
export function settingsError(values: SettingsValues): SettingsError | null {
  const { defaultRestSec: rest, reminderTime: time } = values;
  if (rest !== undefined) {
    if (!Number.isInteger(rest) || rest < REST_MIN_SEC || rest > REST_MAX_SEC) return 'bad_rest';
  }
  // The same limits as a skill's own increment (D-49).
  const increments: [number | undefined, Unit][] = [
    [values.weightIncrementKg, 'kg'],
    [values.weightIncrementLb, 'lb'],
  ];
  for (const [value, unit] of increments) {
    if (value !== undefined && !(value > 0 && value <= MAX_INCREMENT[unit])) return 'bad_increment';
  }
  if (typeof time === 'string' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return 'bad_time';
  return null;
}

/** "HH:MM" moved by `minutes`, wrapping at midnight. */
export function shiftTime(time: string, minutes: number): string {
  const [hh, mm] = time.split(':').map(Number);
  const total = (((hh! * 60 + mm! + minutes) % 1440) + 1440) % 1440;
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(Math.floor(total / 60))}:${two(total % 60)}`;
}

const DAY_MS = 86_400_000;
export const BACKUP_REMINDER_DAYS = 30;

export interface BackupReminderInput {
  lastExportAt: string | null;
  /** Where the 30 days start for someone who has never exported (D-50). */
  onboardingCompletedAt: string | null;
  dismissedAt: string | null;
  hasActivePlan: boolean;
  now: string;
}

/**
 * FR-12.8, AC-45: due with an active plan and no export for 30 days, and not within 30 days of
 * being dismissed.
 */
export function backupReminderDue(input: BackupReminderInput): boolean {
  if (!input.hasActivePlan) return false;
  const waited = (since: string) =>
    Date.parse(input.now) - Date.parse(since) >= BACKUP_REMINDER_DAYS * DAY_MS;
  const since = input.lastExportAt ?? input.onboardingCompletedAt;
  if (since === null || !waited(since)) return false;
  return input.dismissedAt === null || waited(input.dismissedAt);
}
