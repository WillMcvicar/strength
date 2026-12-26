// The workout-day reminder (FR-12.5, DESIGN §2.6): one local notification for the next day with a
// workout, at the chosen time. It is rescheduled after reconcile and after every schedule change,
// under one fixed identifier, so a new one replaces the last. Settings has the switch and the time.
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { nextReminder, type LocalDate, type Reminder } from '@/core';
import type { Db } from '@/data/db';
import { repositories } from '@/data/repositories';
import { localTime, today as clockToday } from '@/services/clock';

import { workoutNames } from './plannedWorkout';

export const REMINDER_ID = 'workout-reminder';
const CHANNEL = 'workout-reminder';

/** Works out the next reminder and replaces the scheduled one; returns what was scheduled. */
export async function syncWorkoutReminder(
  db: Db,
  today: LocalDate = clockToday(),
  nowTime: string = localTime(),
): Promise<Reminder | null> {
  const reminder = await readReminder(db, today, nowTime);
  await Notifications.cancelScheduledNotificationAsync(REMINDER_ID).catch(() => {});
  if (!reminder) return null;
  await ensureChannel();
  await Notifications.scheduleNotificationAsync({
    identifier: REMINDER_ID,
    content: { title: 'Workout today', body: reminder.names.join(' and ') },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: atLocal(reminder.date, reminder.time),
      channelId: CHANNEL,
    },
  }).catch(() => null);
  return reminder;
}

async function ensureChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(CHANNEL, {
    name: 'Workout reminders',
    importance: Notifications.AndroidImportance.DEFAULT,
  }).catch(() => null);
}

/** Asked when reminders are turned on, not at launch (§2.6). False if the user said no. */
export async function allowReminders(): Promise<boolean> {
  try {
    // Android 13 and later show no permission prompt until a channel exists.
    await ensureChannel();
    if ((await Notifications.getPermissionsAsync()).granted) return true;
    return (await Notifications.requestPermissionsAsync()).granted;
  } catch {
    return false;
  }
}

async function readReminder(db: Db, today: LocalDate, nowTime: string): Promise<Reminder | null> {
  const r = repositories(db);
  const [settings, plan] = await Promise.all([r.settings.get(), r.plans.current()]);
  // A paused plan has no workouts due (C-2).
  if (!settings.reminderEnabled || !settings.reminderTime || plan?.status !== 'active') {
    return null;
  }
  const workouts = await r.plannedWorkouts.listByPlan(plan.id);
  const names = await workoutNames(r, workouts);
  return nextReminder(
    workouts.map((w) => ({ ...w, name: names.get(w.cycleWorkoutId) ?? 'Workout' })),
    today,
    nowTime,
    settings.reminderTime,
  );
}

/** A plan date and "HH:MM" as an instant in the device's zone, for the notification trigger. */
function atLocal(date: LocalDate, time: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  return new Date(y!, m! - 1, d, hh, mm);
}
