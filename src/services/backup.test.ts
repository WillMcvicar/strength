// Export and import (FR-12.7, NFR-4, DESIGN §5, §8.5, D-25, D-50), on the Beginner Strength
// template started on Monday 14 September 2026.
import type { Db } from '@/data/db';
import { SCHEMA_VERSION } from '@/data/backup/parse';
import { BACKUP_MIGRATORS } from '@/data/backup/migrations';
import { BACKUP_TABLES } from '@/data/backup/tables';
import { repositories } from '@/data/repositories';
import { SEED_VERSION } from '@/data/seed';

import { openMigratedTestDb } from '../../test/db/betterSqlite3';
import { count, insertGraph } from '../../test/db/rows';
import { idSequence } from '../../test/fixtures/ids';
import { logAndFinish, logDay, on } from '../../test/fixtures/sessions';
import { archiveSkill } from './archiveSkill';
import { completeReview } from './completeReview';
import type { ServiceContext } from './context';
import { loadSamplePlan } from './dev/loadSamplePlan';
import { exportBackup, recordExport, type BackupFile } from './exportBackup';
import { importBackup, readBackup, type ImportBackupResult } from './importBackup';

const ROW = 'skill_barbell_row';
const ctx: ServiceContext = {
  today: '2026-09-14',
  now: '2026-09-14T09:00:00.000Z',
  newId: idSequence('bk'),
};
const later = on(ctx, '2026-09-28');

const open: Db[] = [];
async function freshInstall(): Promise<Db> {
  const db = await openMigratedTestDb();
  open.push(db);
  return db;
}
afterEach(async () => {
  for (const db of open.splice(0)) await db.closeAsync();
});

/** Two weeks of training: six sessions, a row that went up, and cycle 1's review completed. */
async function trained(): Promise<{ db: Db; planId: string }> {
  const db = await freshInstall();
  const r = repositories(db);
  await r.settings.update({ disclaimerAckAt: ctx.now, onboardingCompletedAt: ctx.now, unit: 'lb' });
  await loadSamplePlan(db, ctx);
  const planId = (await r.plans.current())!.id;
  for (const date of ['14', '16', '18', '21', '23', '25'].map((d) => `2026-09-${d}`)) {
    await logAndFinish(db, planId, date, ctx, {
      [ROW]: { reps: 12, loadKg: 60, rpe: 8 },
      skill_lat_pulldown: { reps: 10, loadKg: 50, rpe: 8 },
    });
  }
  const [review] = await r.reviews.listByPlan(planId);
  const done = await completeReview(
    db,
    { reviewId: review!.id, choices: { skill_back_squat: { decision: 'accepted' } } },
    later,
  );
  if (!done.ok) throw new Error(done.reason);
  return { db, planId };
}

const exported = (db: Db) => exportBackup(db, { appVersion: '1.0.0' }, later);
const contents = (file: BackupFile) => JSON.parse(file.json);

async function load(
  db: Db,
  text: string,
  saveCurrent: (file: BackupFile) => Promise<void> = async () => {},
): Promise<ImportBackupResult> {
  const read = readBackup(text);
  if (!read.ok) throw new Error(read.reason);
  return importBackup(db, { backup: read.backup, appVersion: '1.0.0', saveCurrent }, later);
}

describe('AC-69 Backup round-trip', () => {
  it('restores every plan, session, review, 1RM and PR into a fresh install', async () => {
    const { db: source, planId } = await trained();
    const file = await exported(source);
    expect(file.name).toBe('workout-planner-backup-2026-09-28.json');
    const { data, ...head } = contents(file);
    expect(head).toEqual({
      format: 'workout-planner-backup',
      schemaVersion: SCHEMA_VERSION,
      seedVersion: SEED_VERSION,
      appVersion: '1.0.0',
      exportedAt: later.now,
    });
    // The scenario really covers what the criterion lists.
    expect(data.session).toHaveLength(6);
    expect(data.cycle_review).toEqual([expect.objectContaining({ status: 'completed' })]);
    expect(data.personal_record.length).toBeGreaterThan(0);
    expect(
      data.double_progression_state.some(
        (s: { last_increase_session_id: string | null }) => s.last_increase_session_id !== null,
      ),
    ).toBe(true);

    const target = await freshInstall();
    expect(await load(target, file.json)).toEqual({ ok: true });

    const back = contents(await exported(target)).data;
    // Importing records when the data was last exported; nothing else differs.
    expect(back).toEqual({
      ...data,
      settings: [{ ...data.settings[0], last_export_at: later.now }],
    });
    expect((await repositories(target).plans.current())?.id).toBe(planId);
    expect(await target.getAllAsync('PRAGMA foreign_key_check')).toEqual([]);
    expect(await target.getFirstAsync('PRAGMA integrity_check')).toEqual({ integrity_check: 'ok' });
    // Built-in content is untouched.
    expect(await count(target, 'template', 'is_built_in = 1')).toBe(2);
    expect(await count(target, 'phase', 'template_id IS NOT NULL')).toBe(6);
  });

  it('rejects a file with a newer seed version', async () => {
    const { db } = await trained();
    const file = { ...contents(await exported(db)), seedVersion: SEED_VERSION + 1 };
    expect(readBackup(JSON.stringify(file))).toEqual({ ok: false, reason: 'newer_version' });
  });

  it('carries a built-in exercise’s increments and archived flag (D-50)', async () => {
    const source = await freshInstall();
    await repositories(source).skills.update(ROW, { loadIncrementKg: 1.25 });
    await archiveSkill(source, { skillId: 'skill_plank', archived: true }, ctx);
    const target = await freshInstall();
    await load(target, (await exported(source)).json);
    const skills = repositories(target).skills;
    expect(await skills.get(ROW)).toMatchObject({ loadIncrementKg: 1.25, isCustom: false });
    expect(await skills.get('skill_plank')).toMatchObject({ isArchived: true });
  });

  it('restores a row of every table, whatever refers to what (D-25)', async () => {
    const source = await freshInstall();
    await insertGraph(source);
    await source.runAsync(
      "UPDATE planned_workout SET session_id = 'session', status = 'completed'",
    );
    await source.runAsync(
      `INSERT INTO skill (id, name, muscle_group, equipment, tracking_type, is_custom, created_at,
         updated_at) VALUES ('own', 'Own', 'quads', 'other', 'reps_only', 1, 'x', 'x')`,
    );
    const { data } = contents(await exported(source));
    for (const t of BACKUP_TABLES) expect([t.name, data[t.name].length]).toEqual([t.name, 1]);

    // Over existing data, not just a fresh install.
    const { db: target } = await trained();
    expect(await load(target, JSON.stringify(contents(await exported(source))))).toEqual({
      ok: true,
    });
    const back = contents(await exported(target)).data;
    for (const t of BACKUP_TABLES.filter((t) => t.name !== 'settings')) {
      expect([t.name, back[t.name]]).toEqual([t.name, data[t.name]]);
    }
  });
});

describe('AC-41 Import safety', () => {
  it('rejects a file with a newer schemaVersion', async () => {
    const { db } = await trained();
    const file = { ...contents(await exported(db)), schemaVersion: SCHEMA_VERSION + 1, data: {} };
    expect(readBackup(JSON.stringify(file))).toEqual({ ok: false, reason: 'newer_version' });
  });

  it('exports the current data first, then migrates and loads an older file', async () => {
    const { db: source } = await trained();
    const old = contents(await exported(source));
    old.schemaVersion = 1; // before D-30's and D-44's columns
    for (const row of old.data.cycle_slot) delete row.source_cycle_slot_id;
    for (const row of old.data.double_progression_state) delete row.reverted_increase_session_id;

    const read = readBackup(JSON.stringify(old));
    expect(read).toMatchObject({
      ok: true,
      summary: { plans: 1, sessions: 6, lastSession: '2026-09-25' },
    });

    const target = await freshInstall();
    await loadSamplePlan(target, ctx);
    const mine = (await repositories(target).plans.current())!.id;
    let saved: BackupFile | null = null;
    expect(
      await load(target, JSON.stringify(old), async (file) => {
        // Nothing has been replaced yet.
        expect((await repositories(target).plans.current())!.id).toBe(mine);
        saved = file;
      }),
    ).toEqual({ ok: true });
    expect(contents(saved!).data.plan).toEqual([expect.objectContaining({ id: mine })]);
    expect(await count(target, 'session')).toBe(6);
    expect(await count(target, 'plan', `id = '${mine}'`)).toBe(0);
  });

  it('imports nothing when the current data can’t be saved', async () => {
    const { db: source } = await trained();
    const file = await exported(source);
    const target = await freshInstall();
    const result = await load(target, file.json, async () => {
      throw new Error('disk full');
    });
    expect(result).toEqual({ ok: false, reason: 'save_failed' });
    expect(await count(target, 'plan')).toBe(0);
  });

  it.each([
    [
      'a broken link',
      (d: Record<string, Record<string, unknown>[]>) =>
        (d.set_log![0]!.session_exercise_id = 'gone'),
    ],
    [
      'a value the database refuses',
      (d: Record<string, Record<string, unknown>[]>) => (d.plan![0]!.status = 'paused?'),
    ],
  ])('rolls back a file with %s, keeping the current data', async (_name, damage) => {
    const { db } = await trained();
    const before = contents(await exported(db));
    const file = structuredClone(before);
    damage(file.data);
    expect(await load(db, JSON.stringify(file))).toEqual({ ok: false, reason: 'damaged' });
    expect(contents(await exported(db))).toEqual(before);
  });

  it.each([
    ['text that isn’t JSON', () => 'hello', 'not_a_backup'],
    ['another app’s JSON', () => '{"format":"other"}', 'not_a_backup'],
    ['JSON null', () => 'null', 'not_a_backup'],
    ['no data', (f: object) => JSON.stringify({ ...f, data: undefined }), 'damaged'],
    ['a missing table', (f: { data: object }) => alter(f, { plan: undefined }), 'damaged'],
    ['an unknown table', (f: { data: object }) => alter(f, { extra: [] }), 'damaged'],
    ['no settings', (f: { data: object }) => alter(f, { settings: [] }), 'damaged'],
    [
      'a built-in exercise posing as the user’s',
      (f: { data: { skill: object[] } }) => alter(f, { skill: [{ id: 'x', is_custom: 0 }] }),
      'damaged',
    ],
  ])('refuses %s', async (_name, build, reason) => {
    const file = contents(await exported(await freshInstall()));
    expect(readBackup(build(file))).toEqual({ ok: false, reason });
  });

  it('reads a file that starts with a byte-order mark', async () => {
    const { json } = await exported(await freshInstall());
    expect(readBackup(`\uFEFF${json}`)).toMatchObject({ ok: true });
  });

  it('keeps the disclaimer and onboarding done, and reconciles the imported plan (FR-5.3)', async () => {
    const { db: source } = await trained();
    const file = contents(await exported(source));
    file.data.settings[0].disclaimer_ack_at = null;
    file.data.settings[0].onboarding_completed_at = null;
    file.data.cycle_review = [];
    file.data.cycle_review_item = [];
    for (const row of file.data.one_rep_max_history) row.cycle_review_id = null;
    const target = await freshInstall();
    const r = repositories(target);
    await r.settings.update({ disclaimerAckAt: ctx.now, onboardingCompletedAt: ctx.now });
    expect(await load(target, JSON.stringify(file))).toEqual({ ok: true });
    expect(await r.settings.get()).toMatchObject({
      disclaimerAckAt: ctx.now,
      onboardingCompletedAt: ctx.now,
      unit: 'lb',
      lastExportAt: later.now,
    });
    // Cycle 1 is resolved, so its review is due again.
    expect(await count(target, 'cycle_review', "status = 'pending'")).toBe(1);
  });

  it('restores a workout left in progress', async () => {
    const source = await freshInstall();
    await loadSamplePlan(source, ctx);
    const planId = (await repositories(source).plans.current())!.id;
    const sessionId = await logDay(source, planId, '2026-09-14', ctx, {
      [ROW]: { reps: 12, loadKg: 60, rpe: 8 },
    });
    const target = await freshInstall();
    await load(target, (await exported(source)).json);
    expect((await repositories(target).sessions.inProgress())?.id).toBe(sessionId);
  });
});

function alter(file: { data: object }, data: object): string {
  return JSON.stringify({ ...file, data: { ...file.data, ...data } });
}

describe('backup versions (DESIGN §5)', () => {
  it('has a JSON migrator for every schema migration', () => {
    expect(BACKUP_MIGRATORS).toHaveLength(SCHEMA_VERSION - 1);
  });

  it('uses the version the database stores', async () => {
    const meta = repositories(await freshInstall()).appMeta;
    expect(await meta.get('schema_version')).toBe(String(SCHEMA_VERSION));
    expect(await meta.get('seed_version')).toBe(String(SEED_VERSION));
  });

  it('covers every table except app_meta', async () => {
    const tables = await (
      await freshInstall()
    ).getAllAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_\\_%' ESCAPE '\\'",
    );
    const names = tables.map((t) => t.name).filter((n) => n !== 'app_meta' && !/^sqlite/.test(n));
    expect(BACKUP_TABLES.map((t) => t.name).sort()).toEqual(names.sort());
  });
});

describe('recordExport (FR-12.8)', () => {
  it('stores the date of the last export', async () => {
    const db = await freshInstall();
    await recordExport(db, later);
    expect((await repositories(db).settings.get()).lastExportAt).toBe(later.now);
  });
});
