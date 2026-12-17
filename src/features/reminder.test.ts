// The workout-day reminder (FR-12.5, DESIGN §2.6): one notification under a fixed identifier for
// the next day with a workout, rescheduled after every change. It stays off until Settings turns it
// on (Slice 14). Mon/Wed/Fri from Monday 14 September 2026 (test/fixtures/sessions.ts).
import * as Notifications from 'expo-notifications';

import type { Db } from '@/data/db';
import { repositories } from '@/data/repositories';

import { openMigratedTestDb } from '../../test/db/betterSqlite3';
import { idSequence } from '../../test/fixtures/ids';
import { aStartedPlan, START } from '../../test/fixtures/sessions';
import { REMINDER_ID, syncWorkoutReminder } from './reminder';

jest.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 3 },
  SchedulableTriggerInputTypes: { DATE: 'date' },
  setNotificationChannelAsync: jest.fn(async () => null),
  scheduleNotificationAsync: jest.fn(async () => 'workout-reminder'),
  cancelScheduledNotificationAsync: jest.fn(async () => {}),
}));

let db: Db;
const ctx = { today: START, now: `${START}T07:00:00.000Z`, newId: idSequence('r') };

beforeEach(async () => {
  jest.clearAllMocks();
  db = await openMigratedTestDb();
});

afterEach(async () => {
  await db.closeAsync();
});

const scheduled = () => jest.mocked(Notifications.scheduleNotificationAsync).mock.calls;
const turnOn = (reminderTime = '18:00') =>
  repositories(db).settings.update({ reminderEnabled: true, reminderTime });

describe('workout-day reminder (FR-12.5, §2.6)', () => {
  it('only clears the old reminder while reminders are off', async () => {
    await aStartedPlan(db, ctx);
    expect(await syncWorkoutReminder(db, START, '07:00')).toBeNull();
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith(REMINDER_ID);
    expect(scheduled()).toHaveLength(0);
  });

  it('reminds at the chosen time on a workout day, naming the workout', async () => {
    await aStartedPlan(db, ctx);
    await turnOn();

    expect(await syncWorkoutReminder(db, START, '07:00')).toEqual({
      date: START,
      time: '18:00',
      names: ['Full body A'],
    });
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith(REMINDER_ID);
    expect(scheduled()).toEqual([
      [
        {
          identifier: REMINDER_ID,
          content: { title: 'Workout today', body: 'Full body A' },
          trigger: {
            type: 'date',
            // 18:00 on Monday 14 September in the device's own zone.
            date: new Date(2026, 8, 14, 18, 0),
            channelId: 'workout-reminder',
          },
        },
      ],
    ]);
  });

  it('moves on to the next workout day once today’s reminder time has passed', async () => {
    await aStartedPlan(db, ctx);
    await turnOn();
    expect(await syncWorkoutReminder(db, START, '18:30')).toMatchObject({
      date: '2026-09-16',
      names: ['Full body B'],
    });
  });

  it('has nothing to remind about without a running plan', async () => {
    await turnOn();
    expect(await syncWorkoutReminder(db, START, '07:00')).toBeNull();

    // A paused plan has no workouts due (C-2). Pausing is Slice 12's, so set it directly.
    const { planId } = await aStartedPlan(db, ctx);
    await repositories(db).plans.update(planId, { status: 'paused', pausedOn: START });
    expect(await syncWorkoutReminder(db, START, '07:00')).toBeNull();
    expect(scheduled()).toHaveLength(0);
  });
});
