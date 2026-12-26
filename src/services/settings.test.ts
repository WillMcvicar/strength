// Settings services (FR-12.1–12.6, FR-12.8, FR-6.2, DESIGN §7.14, D-50).
import type { Db } from '@/data/db';
import { repositories } from '@/data/repositories';

import { openMigratedTestDb } from '../../test/db/betterSqlite3';
import { idSequence } from '../../test/fixtures/ids';
import { dismissBackupReminder } from './dismissBackupReminder';
import { resetTips } from './resetTips';
import { updateSettings } from './updateSettings';

const ctx = { today: '2026-09-14', now: '2026-09-14T09:00:00.000Z', newId: idSequence('st') };
let db: Db;
beforeEach(async () => {
  db = await openMigratedTestDb();
});
afterEach(async () => {
  await db.closeAsync();
});
const settings = () => repositories(db).settings.get();

describe('updateSettings (FR-12.1–12.6)', () => {
  it('saves what it is given and leaves the rest', async () => {
    const before = await settings();
    const change = { unit: 'lb', defaultRestSec: 90, weekStart: 0, theme: 'dark' } as const;
    expect(await updateSettings(db, change, ctx)).toEqual({ ok: true });
    expect(await settings()).toEqual({ ...before, ...change });
  });

  it('refuses a value outside its limits, and saves none of the change', async () => {
    const before = await settings();
    expect(await updateSettings(db, { unit: 'lb', weightIncrementKg: 0 }, ctx)).toEqual({
      ok: false,
      reason: 'bad_increment',
    });
    expect(await settings()).toEqual(before);
  });

  it('does nothing with no change', async () => {
    expect(await updateSettings(db, {}, ctx)).toEqual({ ok: true });
  });
});

describe('tips and the backup reminder', () => {
  it('resets the tips and turns them on (FR-6.2)', async () => {
    await repositories(db).settings.update({ seenTips: ['tip_rpe_picker'], tipsEnabled: false });
    await resetTips(db, ctx);
    expect(await settings()).toMatchObject({ seenTips: [], tipsEnabled: true });
  });

  it('records when the reminder was dismissed (AC-45)', async () => {
    await dismissBackupReminder(db, ctx);
    expect((await settings()).backupReminderDismissedAt).toBe(ctx.now);
  });
});
