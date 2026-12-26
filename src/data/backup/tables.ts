// What a backup holds (DESIGN §5, D-50). Every table except `app_meta`, parents first. Built-in
// skills and templates are left out because the app seeds them; what the user can change on a
// built-in skill travels separately as `builtin_skill`.
import { is } from 'drizzle-orm';
import {
  getTableConfig,
  SQLiteBoolean,
  SQLiteInteger,
  SQLiteReal,
  SQLiteTextJson,
  type SQLiteTable,
} from 'drizzle-orm/sqlite-core';
import { z } from 'zod';

import * as schema from '../schema';

const USER_PHASES = `SELECT id FROM phase WHERE plan_id IS NOT NULL
  OR template_id IN (SELECT id FROM template WHERE is_built_in = 0)`;
const USER_WORKOUTS = `SELECT id FROM cycle_workout WHERE phase_id IN (${USER_PHASES})`;
const USER_EXERCISES = `SELECT id FROM cycle_exercise WHERE cycle_workout_id IN (${USER_WORKOUTS})`;

export interface BackupTable {
  name: string;
  table: SQLiteTable;
  /** Picks the user's rows where a table also holds built-in ones. */
  where?: string;
  /** Columns a user's row must hold these values in, so a file can't add built-in rows. */
  fixed?: Record<string, number>;
}

/** Parents before children, as far as the cycles allow (D-25). */
export const BACKUP_TABLES: readonly BackupTable[] = [
  { name: 'settings', table: schema.settings, fixed: { id: 1 } },
  { name: 'skill', table: schema.skill, where: 'is_custom = 1', fixed: { is_custom: 1 } },
  {
    name: 'template',
    table: schema.template,
    where: 'is_built_in = 0',
    fixed: { is_built_in: 0 },
  },
  { name: 'plan', table: schema.plan },
  { name: 'plan_skill', table: schema.planSkill },
  { name: 'phase', table: schema.phase, where: `id IN (${USER_PHASES})` },
  { name: 'increase_rule', table: schema.increaseRule, where: `phase_id IN (${USER_PHASES})` },
  { name: 'cycle_workout', table: schema.cycleWorkout, where: `phase_id IN (${USER_PHASES})` },
  { name: 'cycle_slot', table: schema.cycleSlot, where: `phase_id IN (${USER_PHASES})` },
  {
    name: 'cycle_exercise',
    table: schema.cycleExercise,
    where: `cycle_workout_id IN (${USER_WORKOUTS})`,
  },
  { name: 'cycle_set', table: schema.cycleSet, where: `cycle_exercise_id IN (${USER_EXERCISES})` },
  { name: 'planned_workout', table: schema.plannedWorkout },
  { name: 'double_progression_state', table: schema.doubleProgressionState },
  { name: 'cycle_review', table: schema.cycleReview },
  { name: 'cycle_review_item', table: schema.cycleReviewItem },
  { name: 'one_rep_max_history', table: schema.oneRepMaxHistory },
  { name: 'schedule_change', table: schema.scheduleChange },
  { name: 'session', table: schema.session },
  { name: 'session_exercise', table: schema.sessionExercise },
  { name: 'set_log', table: schema.setLog },
  { name: 'personal_record', table: schema.personalRecord },
];

export const BUILTIN_SKILL = 'builtin_skill';
export const BUILTIN_SKILL_COLUMNS = [
  'id',
  'load_increment_kg',
  'load_increment_lb',
  'is_archived',
] as const;

export const columnsOf = (t: BackupTable): string[] =>
  getTableConfig(t.table).columns.map((c) => c.name);

const flag = z.union([z.literal(0), z.literal(1)]);
const json = z.string().refine((text) => {
  try {
    return typeof JSON.parse(text) === 'object';
  } catch {
    return false;
  }
});

/**
 * A row's shape, taken from the Drizzle schema so the two can't drift. Rows are as SQLite stores
 * them: §4 column names, 0/1 booleans and JSON as text. Ranges, enums and links are left to the
 * database's own CHECKs and foreign keys, which roll the import back.
 */
function rowSchema(t: BackupTable) {
  const shape: Record<string, z.ZodType> = {};
  for (const column of getTableConfig(t.table).columns) {
    const fixed = t.fixed?.[column.name];
    const base =
      fixed !== undefined
        ? z.literal(fixed)
        : is(column, SQLiteBoolean)
          ? flag
          : is(column, SQLiteInteger)
            ? z.int()
            : is(column, SQLiteReal)
              ? z.number()
              : is(column, SQLiteTextJson)
                ? json
                : z.string();
    shape[column.name] = column.notNull ? base : base.nullable();
  }
  return z.strictObject(shape);
}

/** The current version's `data`, checked after the JSON migrators have run. */
export const dataSchema = z.strictObject({
  ...Object.fromEntries(
    BACKUP_TABLES.map((t) => {
      const rows = z.array(rowSchema(t));
      return [t.name, t.name === 'settings' ? rows.length(1) : rows];
    }),
  ),
  [BUILTIN_SKILL]: z.array(
    z.strictObject({
      id: z.string(),
      load_increment_kg: z.number().positive().nullable(),
      load_increment_lb: z.number().positive().nullable(),
      is_archived: flag,
    }),
  ),
});
