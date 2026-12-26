// Export, import and the backup reminder (FR-12.7, FR-12.8, NFR-4, DESIGN §5, §7.2, §7.14, D-50).
import Constants from 'expo-constants';
import { useCallback, useRef, useState } from 'react';

import { backupReminderDue } from '@/core';
import type { Db } from '@/data/db';
import { rawDatabaseUri, readRawDatabase } from '@/data/drivers/expoSqlite';
import { repositories } from '@/data/repositories';
import { now as clockNow, today } from '@/services/clock';
import { dismissBackupReminder } from '@/services/dismissBackupReminder';
import { exportBackup, recordExport } from '@/services/exportBackup';
import {
  importBackup,
  readBackup,
  type Backup,
  type BackupProblem,
  type BackupSummary,
} from '@/services/importBackup';

import { DATABASE_NAME, useDb } from './database';
import {
  beforeImport,
  pickText,
  pruneBeforeImport,
  saveBeforeImport,
  shareBackup,
  shareDatabase,
  shareFile,
} from './files';
import { allowReminders, syncWorkoutReminder } from './reminder';
import { stopRest } from './restTimer';
import { serviceContext } from './serviceContext';
import { useLiveQuery } from './useLiveQuery';

export const appVersion = (): string => Constants.expoConfig?.version ?? 'unknown';

const EXPORT_FAILED = 'Your data couldn’t be exported. Try again.';
const PROBLEMS: Record<BackupProblem | 'save_failed' | 'unreadable', string> = {
  not_a_backup: 'This isn’t a Workout Planner backup. Pick a file you exported from this app.',
  newer_version:
    'This backup is from a newer version of the app. Update the app, then import it again.',
  damaged: 'This backup is damaged and can’t be used. Your data hasn’t changed.',
  save_failed:
    'Your current data couldn’t be backed up first, so nothing was imported. Free up some space and try again.',
  unreadable: 'This file couldn’t be opened. Try again.',
};

export type Outcome = { ok: true } | { ok: false; message: string };

/** Runs one task at a time: a second tap while a share sheet or picker is open does nothing. */
function useOneAtATime() {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const run = useCallback(async <T>(task: () => Promise<T>): Promise<T | null> => {
    if (running.current) return null;
    running.current = true;
    setBusy(true);
    try {
      return await task();
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);
  return { run, busy };
}

async function exportNow(db: Db): Promise<Outcome> {
  try {
    const file = await exportBackup(db, { appVersion: appVersion() }, serviceContext());
    await shareBackup(file.name, file.json);
    await recordExport(db, serviceContext());
    return { ok: true };
  } catch {
    return { ok: false, message: EXPORT_FAILED };
  }
}

/** Null from `exportData` means one is already running. */
export function useExport(): { exportData: () => Promise<Outcome | null>; exporting: boolean } {
  const db = useDb();
  const { run, busy } = useOneAtATime();
  const exportData = useCallback(() => run(() => exportNow(db)), [db, run]);
  return { exportData, exporting: busy };
}

export type PickedBackup =
  | { status: 'ready'; backup: Backup; summary: BackupSummary }
  | { status: 'failed'; message: string };

export interface ImportState {
  /** Null when the user cancels the picker. */
  pick: () => Promise<PickedBackup | null>;
  importData: (backup: Backup) => Promise<Outcome | null>;
  importing: boolean;
  /** Shares the backup from before the last import; null when there is none. */
  sharePrevious: (() => Promise<Outcome | null>) | null;
}

export function useImport(): ImportState {
  const db = useDb();
  const { run, busy } = useOneAtATime();
  const [previous, setPrevious] = useState(beforeImport);

  const pick = useCallback(
    () =>
      run(async (): Promise<PickedBackup | null> => {
        try {
          const text = await pickText();
          if (text === null) return null;
          const read = readBackup(text);
          return read.ok
            ? { status: 'ready', backup: read.backup, summary: read.summary }
            : { status: 'failed', message: PROBLEMS[read.reason] };
        } catch {
          return { status: 'failed', message: PROBLEMS.unreadable };
        }
      }),
    [run],
  );

  const importData = useCallback(
    (backup: Backup) =>
      run(async (): Promise<Outcome> => {
        const ctx = serviceContext();
        let saved: { discard(): void } | null = null;
        const result = await importBackup(
          db,
          {
            backup,
            appVersion: appVersion(),
            saveCurrent: async (file) => {
              saved = await saveBeforeImport(file.json, ctx.now);
            },
          },
          ctx,
        );
        if (!result.ok) {
          quietly(() => saved?.discard());
          return { ok: false, message: PROBLEMS[result.reason] };
        }
        // The data is in. Nothing after this may report a failure.
        quietly(pruneBeforeImport);
        quietly(() => setPrevious(beforeImport()));
        await stopRest().catch(() => {});
        await remindAfterImport(db).catch(() => {});
        return { ok: true };
      }),
    [db, run],
  );

  const sharePrevious = useCallback(
    () =>
      run(async (): Promise<Outcome> => {
        try {
          await previous!.share();
          return { ok: true };
        } catch {
          return { ok: false, message: EXPORT_FAILED };
        }
      }),
    [previous, run],
  );

  return { pick, importData, importing: busy, sharePrevious: previous && sharePrevious };
}

/** The file may turn reminders on, on a phone that has never been asked to allow them (§2.6). */
async function remindAfterImport(db: Db): Promise<void> {
  if ((await repositories(db).settings.get()).reminderEnabled) await allowReminders();
  await syncWorkoutReminder(db);
}

function quietly(task: () => void): void {
  try {
    task();
  } catch {
    // Tidying up files never matters more than the result.
  }
}

/** FR-12.8, AC-45: whether Today shows "Back up your data". `now` is injectable for tests. */
export function useBackupReminder(now: string = clockNow()): {
  due: boolean;
  dismiss: () => Promise<void>;
} {
  const db = useDb();
  // Read per day: `now` itself changes on every render.
  const day = now.slice(0, 10);
  const view = useLiveQuery(
    async (d) => {
      const r = repositories(d);
      const [settings, plan] = await Promise.all([r.settings.get(), r.plans.current()]);
      return backupReminderDue({
        lastExportAt: settings.lastExportAt,
        onboardingCompletedAt: settings.onboardingCompletedAt,
        dismissedAt: settings.backupReminderDismissedAt,
        hasActivePlan: plan?.status === 'active',
        now,
      });
    },
    [day],
  );
  const dismiss = useCallback(async () => {
    await dismissBackupReminder(db, serviceContext());
  }, [db]);
  return { due: view.status === 'ready' && view.data, dismiss };
}

/**
 * "Export raw database" on the launch failure screen (§4.6). The app's database may not be open,
 * so this goes to the file itself.
 */
export async function exportRawDatabase(): Promise<Outcome> {
  try {
    let bytes: Uint8Array;
    try {
      bytes = await readRawDatabase(DATABASE_NAME);
    } catch {
      // SQLite can't read it: share the file as it is.
      await shareFile(rawDatabaseUri(DATABASE_NAME));
      return { ok: true };
    }
    await shareDatabase(`workout-planner-raw-${today()}.db`, bytes);
    return { ok: true };
  } catch {
    return { ok: false, message: 'The database couldn’t be exported. Try again.' };
  }
}
