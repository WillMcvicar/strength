// Schedule history (FR-4.13, DESIGN §3.8, §4.5): one row per shift, move or other schedule change,
// newest first. Undo writes the payload's `from` dates back and sets `undone_at`.
import { desc, eq, sql } from 'drizzle-orm';

import type { ScheduleChange } from '@/core/types';

import type { Orm } from '../orm';
import { scheduleChange } from '../schema';

export function scheduleChangeRepository(o: Orm) {
  return {
    async insert(row: ScheduleChange): Promise<void> {
      await o.insert(scheduleChange).values(row);
    },

    async get(id: string): Promise<ScheduleChange | null> {
      return (await o.query.scheduleChange.findFirst({ where: eq(scheduleChange.id, id) })) ?? null;
    },

    /** Newest first; two changes in the same instant keep the order they were made in. */
    async listByPlan(planId: string): Promise<ScheduleChange[]> {
      return o
        .select()
        .from(scheduleChange)
        .where(eq(scheduleChange.planId, planId))
        .orderBy(desc(scheduleChange.createdAt), desc(sql`rowid`));
    },

    async markUndone(id: string, at: string): Promise<void> {
      await o.update(scheduleChange).set({ undoneAt: at }).where(eq(scheduleChange.id, id));
    },
  };
}
