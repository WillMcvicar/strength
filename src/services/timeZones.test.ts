// Plan dates are local calendar dates, so a time-zone change or daylight saving can't move a
// workout (NFR-12, DESIGN §3.15, §9.4). CI also runs every test under three time zones.
import { localDateFrom, todayCard, weekday } from '@/core';
import { repositories } from '@/data/repositories';

import { openMigratedTestDb } from '../../test/db/betterSqlite3';
import { idSequence } from '../../test/fixtures/ids';
import { aStartedPlan, START } from '../../test/fixtures/sessions';
import { reconcile } from './reconcile';

/** The date on the wall in `timeZone` at `instant`, as src/services/clock.ts reads it. */
function localDateIn(timeZone: string, instant: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(new Date(instant));
  const part = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  return localDateFrom(part('year'), part('month'), part('day'));
}

describe('AC-42 Time zones', () => {
  it.each([
    ['at home in Auckland', 'Pacific/Auckland', '2026-09-15T20:00:00.000Z', '2026-09-16'],
    ['after flying to New York', 'America/New_York', '2026-09-16T12:00:00.000Z', '2026-09-16'],
    // Clocks go forward in New Zealand on Sunday 27 September, and back in the US on 1 November.
    ['after daylight saving begins', 'Pacific/Auckland', '2026-09-29T19:00:00.000Z', '2026-09-30'],
    ['after daylight saving ends', 'America/New_York', '2026-11-04T13:00:00.000Z', '2026-11-04'],
  ])('shows Wednesday’s workout on Wednesday %s', async (_name, zone, instant, wednesday) => {
    const db = await openMigratedTestDb();
    const ctx = { today: START, now: `${START}T07:00:00.000Z`, newId: idSequence('tz') };
    const { planId } = await aStartedPlan(db, ctx);
    const list = () => repositories(db).plannedWorkouts.listByPlan(planId);
    const before = await list();

    const today = localDateIn(zone, instant);
    expect(today).toBe(wednesday);
    expect(weekday(today)).toBe(3);
    await reconcile(db, { ...ctx, today, now: instant });

    const workouts = await list();
    expect(workouts.map((w) => w.scheduledDate)).toEqual(before.map((w) => w.scheduledDate));
    const card = todayCard({ hasPlan: true, workouts, today, inProgressWorkoutId: null });
    expect(card).toMatchObject({ kind: 'workout', workout: { scheduledDate: wednesday } });
    await db.closeAsync();
  });
});
