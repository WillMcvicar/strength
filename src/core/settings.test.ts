// The rules behind Settings (FR-12.2–12.5, FR-12.8, D-50).
import { backupReminderDue, settingsError, shiftTime, type SettingsValues } from './settings';

describe('settingsError (FR-12.2, FR-12.4, FR-12.5)', () => {
  it.each<[SettingsValues, ReturnType<typeof settingsError>]>([
    [{}, null],
    [{ unit: 'lb', theme: 'dark', weekStart: 0 }, null],
    [{ defaultRestSec: 15 }, null],
    [{ defaultRestSec: 600 }, null],
    [{ defaultRestSec: 0 }, 'bad_rest'],
    [{ defaultRestSec: 615 }, 'bad_rest'],
    [{ defaultRestSec: 90.5 }, 'bad_rest'],
    [{ weightIncrementKg: 25 }, null],
    [{ weightIncrementKg: 25.5 }, 'bad_increment'],
    [{ weightIncrementKg: 0 }, 'bad_increment'],
    [{ weightIncrementKg: Number.NaN }, 'bad_increment'],
    [{ weightIncrementLb: 50 }, null],
    [{ weightIncrementLb: 51 }, 'bad_increment'],
    [{ reminderTime: null }, null],
    [{ reminderTime: '23:59' }, null],
    [{ reminderTime: '24:00' }, 'bad_time'],
    [{ reminderTime: '8:00' }, 'bad_time'],
  ])('%j → %s', (values, expected) => {
    expect(settingsError(values)).toBe(expected);
  });
});

describe('shiftTime', () => {
  it.each([
    ['08:00', 15, '08:15'],
    ['08:00', -15, '07:45'],
    ['23:30', 60, '00:30'],
    ['00:00', -15, '23:45'],
  ])('%s moved %i minutes is %s', (time, minutes, expected) => {
    expect(shiftTime(time, minutes)).toBe(expected);
  });
});

describe('backupReminderDue (FR-12.8, D-50)', () => {
  const base = {
    lastExportAt: null,
    onboardingCompletedAt: '2026-09-01T08:00:00.000Z',
    dismissedAt: null,
    hasActivePlan: true,
    now: '2026-10-01T08:00:00.000Z', // exactly 30 days on
  };
  it.each([
    ['30 days after onboarding, never exported', {}, true],
    ['just under 30 days', { now: '2026-10-01T07:59:59.000Z' }, false],
    ['no active plan', { hasActivePlan: false }, false],
    ['exported since', { lastExportAt: '2026-09-20T08:00:00.000Z' }, false],
    ['last export 30 days ago', { lastExportAt: '2026-09-01T08:00:00.000Z' }, true],
    ['dismissed yesterday', { dismissedAt: '2026-09-30T08:00:00.000Z' }, false],
    ['dismissed 30 days ago', { dismissedAt: '2026-09-01T08:00:00.000Z' }, true],
    ['nothing to count from', { onboardingCompletedAt: null }, false],
  ])('%s', (_name, change, due) => {
    expect(backupReminderDue({ ...base, ...change })).toBe(due);
  });
});
