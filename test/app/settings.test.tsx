// Settings, backups and the backup reminder through the real screens (FR-12, FR-5.3, FR-6.2,
// NFR-4, DESIGN §5, §7.2, §7.14, D-50), on the gym-test harness: a migrated in-memory database, and
// fakes for the clock, router, files, share sheet and notifications.
// The harness comes first: its mocks must be in place before any app module loads.
import { mockFiles, mockNotifications, Phone } from './gymsim/harness';

import { screen } from '@testing-library/react-native';
import { Appearance, Linking } from 'react-native';

import { serviceContext } from '@/features/serviceContext';
import { loadSamplePlan } from '@/services/dev/loadSamplePlan';

jest.setTimeout(120_000);

let phone: Phone;
afterEach(async () => phone?.shutdown());

async function onboarded(name = 'settings'): Promise<Phone> {
  const p = await Phone.install(name);
  p.at('2026-09-14', '17:00'); // a Monday
  await p.launch();
  await p.tap('I understand');
  await p.launch();
  await p.tap('Next');
  await p.tap('Next');
  await p.tap('Skip for now');
  return p;
}
const withPlan = (p: Phone) => loadSamplePlan(p.live.db, serviceContext());
const stored = () => phone.repos.settings.get();

describe('Settings (FR-12, §7.14)', () => {
  it('changes units, increments, rest, week start, theme and screen-on as they are tapped', async () => {
    phone = await onboarded();
    await phone.open('/settings');

    await phone.tap('Pounds (lb)');
    await phone.tap('Increment in lb, 5 lb');
    await phone.tap('1');
    await phone.tap('0');
    await phone.tap('Save');
    expect(phone.has('Increment in lb, 10 lb')).toBe(true);

    await phone.tap('Decrease default rest');
    expect(phone.has('Default rest: 1:45')).toBe(true);
    await phone.tap('Sunday');
    await phone.tap('Keep the screen on during a workout');
    await phone.tap('Alert me when rest is over');
    await phone.tap('Dark');

    expect(await stored()).toMatchObject({
      unit: 'lb',
      weightIncrementLb: 10,
      weightIncrementKg: 2.5,
      defaultRestSec: 105,
      weekStart: 0,
      keepAwake: false,
      restTimerAlerts: false,
      theme: 'dark',
    });
  });

  it('refuses an increment of 0, and says what is allowed', async () => {
    phone = await onboarded();
    await phone.open('/settings');
    await phone.tap('Increment in kg, 2.5 kg');
    await phone.tap('0');
    await phone.tap('Save');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Enter an increment above 0, up to 25 kg or 50 lb.',
    );
    expect((await stored()).weightIncrementKg).toBe(2.5);
  });

  it('turns the workout reminder on, at a time the user picks (FR-12.5)', async () => {
    phone = await onboarded();
    await withPlan(phone);
    await phone.open('/settings');
    await phone.tap('Remind me on workout days');
    expect(phone.has('Reminder at 08:00')).toBe(true);
    await phone.tap('Decrease hour');
    await phone.tap('Increase minutes');
    expect(phone.has('Reminder at 07:05')).toBe(true);
    expect(await stored()).toMatchObject({ reminderEnabled: true, reminderTime: '07:05' });
    expect(mockNotifications.scheduled.length).toBeGreaterThan(0);

    await phone.tap('Remind me on workout days');
    expect(await stored()).toMatchObject({ reminderEnabled: false, reminderTime: '07:05' });
  });

  it('leaves the reminder off when notifications aren’t allowed, and says why (§2.6)', async () => {
    phone = await onboarded();
    mockNotifications.granted = false;
    await phone.open('/settings');
    await phone.tap('Remind me on workout days');
    expect(phone.has(/Notifications are off for this app/)).toBe(true);
    expect((await stored()).reminderEnabled).toBe(false);
  });

  it('turns tips off, and brings every tip back (FR-6.2)', async () => {
    phone = await onboarded();
    await phone.repos.settings.update({ seenTips: ['tip_rpe_picker'] });
    await phone.open('/settings');
    await phone.tap('Show tips');
    expect((await stored()).tipsEnabled).toBe(false);
    await phone.tap('Show all tips again');
    expect(await stored()).toMatchObject({ tipsEnabled: true, seenTips: [] });
  });

  it('keeps the disclaimer readable under About (FR-5.3, AC-36)', async () => {
    phone = await onboarded();
    await phone.open('/settings');
    await phone.tap('Disclaimer');
    expect(phone.route).toBe('/settings/disclaimer');
    expect(phone.has('You train at your own risk.')).toBe(true);
    expect(phone.has('I understand')).toBe(false);
    await phone.tap('Settings');
    expect(phone.route).toBe('/settings');
  });

  it('lists the open-source notices and links to the source', async () => {
    phone = await onboarded();
    await phone.open('/settings');
    const open = jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('no browser'));
    await phone.tap('Source code on GitHub');
    expect(open).toHaveBeenCalledWith('https://github.com/WillMcvicar/strength');
    expect(phone.has(/Couldn’t open https/)).toBe(true);

    await phone.tap('Open-source notices');
    expect(phone.has('expo-sqlite')).toBe(true);
    expect(phone.has('@expo-google-fonts/barlow')).toBe(true);
  });
});

describe('Export and import (FR-12.7, NFR-4)', () => {
  it('exports, then restores the file after a confirmation, keeping the replaced data', async () => {
    phone = await onboarded();
    await withPlan(phone);
    await phone.open('/settings');
    expect(phone.has('You haven’t exported your data yet.')).toBe(true);
    await phone.tap('Export data');
    const uri = 'cache/workout-planner-backup-2026-09-14.json';
    expect(mockFiles.shared).toEqual([uri]);
    expect(phone.has('Last export: Mon 14 Sep 2026')).toBe(true);

    // A later change, which importing the file undoes.
    await phone.tap('Pounds (lb)');
    expect(phone.has('Share backup from before import')).toBe(false);
    mockFiles.picks = uri;
    await phone.tap('Import data');
    expect(phone.has(/This backup has 1 plan, 0 sessions\. It replaces everything/)).toBe(true);
    await phone.tap('Cancel');
    expect((await stored()).unit).toBe('lb');

    await phone.tap('Import data');
    await phone.tap('Replace my data');
    expect(phone.has('Your backup has been imported.')).toBe(true);
    expect((await stored()).unit).toBe('kg');

    await phone.tap('Share backup from before import');
    const saved = mockFiles.shared.at(-1)!;
    expect(saved).toMatch(/^document\/backups\/before-import-.*\.json$/);
    const before = JSON.parse(mockFiles.files.get(saved) as string);
    expect(before.data.settings[0].unit).toBe('lb');
  });

  it('keeps only the newest backup from before an import', async () => {
    phone = await onboarded();
    await phone.open('/settings');
    await phone.tap('Export data');
    mockFiles.picks = mockFiles.shared[0]!;
    for (const time of ['18:00', '19:00']) {
      phone.at('2026-09-14', time);
      await phone.tap('Import data');
      await phone.tap('Replace my data');
    }
    const kept = [...mockFiles.files.keys()].filter((f) => f.startsWith('document/'));
    expect(kept).toHaveLength(1);
  });

  it.each([
    ['a file that isn’t a backup', () => 'hello', /isn’t a Workout Planner backup/],
    [
      'a backup from a newer version (AC-41)',
      (json: string) => JSON.stringify({ ...JSON.parse(json), schemaVersion: 99 }),
      /from a newer version of the app/,
    ],
  ])('explains %s, and changes nothing', async (_name, change, message) => {
    phone = await onboarded();
    await phone.open('/settings');
    await phone.tap('Export data');
    const json = mockFiles.files.get(mockFiles.shared[0]!) as string;
    mockFiles.files.set('picked', change(json));
    mockFiles.picks = 'picked';
    await phone.tap('Import data');
    expect(phone.has(message)).toBe(true);
    expect(phone.has('Replace my data')).toBe(false);
  });

  it('drops the pre-import backup when the import itself fails', async () => {
    phone = await onboarded();
    await withPlan(phone);
    await phone.open('/settings');
    await phone.tap('Export data');
    const file = JSON.parse(mockFiles.files.get(mockFiles.shared[0]!) as string);
    file.data.plan[0].status = 'unknown'; // the database's own CHECK refuses it
    mockFiles.files.set('picked', JSON.stringify(file));
    mockFiles.picks = 'picked';
    await phone.tap('Import data');
    await phone.tap('Replace my data');
    expect(phone.has(/This backup is damaged/)).toBe(true);
    expect([...mockFiles.files.keys()].filter((f) => f.startsWith('document/'))).toEqual([]);
    expect((await phone.repos.plans.current())?.status).toBe('active');
  });

  it('imports nothing when there is no space to back up the current data first', async () => {
    phone = await onboarded();
    await withPlan(phone);
    await phone.open('/settings');
    await phone.tap('Export data');
    await phone.tap('Pounds (lb)');
    mockFiles.picks = mockFiles.shared[0]!;
    await phone.tap('Import data');
    mockFiles.full = true;
    await phone.tap('Replace my data');
    expect(phone.has(/nothing was imported/)).toBe(true);
    expect(phone.has('Share backup from before import')).toBe(false);
    expect([...mockFiles.files.keys()].filter((f) => f.startsWith('document/'))).toEqual([]);
    expect((await stored()).unit).toBe('lb');
  });

  it('does nothing when the picker is cancelled or the file can’t be read', async () => {
    phone = await onboarded();
    await phone.open('/settings');
    await phone.tap('Import data');
    expect(screen.queryByRole('alert')).toBeNull();
    mockFiles.picks = 'gone';
    await phone.tap('Import data');
    expect(phone.has('This file couldn’t be opened. Try again.')).toBe(true);
  });
});

describe('AC-45 Backup reminder', () => {
  const REMINDER = 'Back up your data';
  const openToday = async (date: string) => {
    phone.at(date);
    await phone.launch();
  };

  it('shows one dismissible reminder after 30 days, and not again for 30 days', async () => {
    phone = await onboarded();
    await withPlan(phone);
    await openToday('2026-10-13'); // 29 days after onboarding
    expect(phone.has(REMINDER)).toBe(false);

    await openToday('2026-10-15');
    expect(screen.getAllByText(REMINDER)).toHaveLength(1);
    await phone.tap('Dismiss backup reminder');
    expect(phone.has(REMINDER)).toBe(false);

    await openToday('2026-11-13');
    expect(phone.has(REMINDER)).toBe(false);
    await openToday('2026-11-15');
    expect(phone.has(REMINDER)).toBe(true);

    // Exporting from the banner clears it, for another 30 days.
    await phone.tap('Export');
    expect(mockFiles.shared).toHaveLength(1);
    expect(phone.has(REMINDER)).toBe(false);
  });

  it('needs an active plan', async () => {
    phone = await onboarded();
    await openToday('2026-12-01');
    expect(phone.has(REMINDER)).toBe(false);
  });
});

describe('the first deload week’s tip (FR-6.2)', () => {
  it('shows on Today in week 7 until it is dismissed', async () => {
    phone = await onboarded();
    await withPlan(phone);
    phone.at('2026-10-20'); // week 6
    await phone.launch();
    expect(phone.has('Tip: Deload week')).toBe(false);
    phone.at('2026-10-26'); // week 7, the deload
    await phone.launch();
    expect(phone.has('Tip: Deload week')).toBe(true);
    await phone.tap('Got it');
    expect(phone.has('Tip: Deload week')).toBe(false);
  });
});

describe('the stored theme (FR-12.6)', () => {
  it('is applied to the whole app, and "Match phone" hands it back', async () => {
    const { applyTheme } = jest.requireActual('@/features/theme');
    const set = jest.spyOn(Appearance, 'setColorScheme').mockImplementation(() => {});
    applyTheme('dark');
    applyTheme('system');
    expect(set.mock.calls).toEqual([['dark'], ['unspecified']]);
    set.mockRestore();
  });
});
