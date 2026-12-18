// Cycle Review fixtures (FR-3.8, DESIGN §3.11): a squat block on Mon/Wed/Fri from Monday 14
// September 2026 with 2-week cycles, so cycle 2 is weeks 3–4 and cycle 3 weeks 5–6.
import { addDays } from '@/core';
import type { Db } from '@/data/db';
import { repositories } from '@/data/repositories';
import type { ServiceContext } from '@/services/context';
import { startPlan } from '@/services/startPlan';

import { aPlan, sets, strength, topSet, type PhaseSpec } from './plans';
import { START } from './sessions';

export const SQUAT = 'skill_back_squat';
export const BENCH = 'skill_bench_press';
/** Monday, Wednesday and Friday of plan week `w`. */
export const days = (w: number) => [0, 2, 4].map((d) => addDays(START, 7 * (w - 1) + d));
export const weeks = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => days(from + i)).flat();

export interface SquatBlockOptions {
  weeks?: number;
  phase?: PhaseSpec;
  oneRm?: number;
  withTopSet?: boolean;
  withBench?: boolean;
}

/**
 * Plan `plan`: squat 3 × 5 at 80% TM (110 kg 1RM, TM 99 kg), a +5 kg rule and every-cycle
 * reviews, started on Monday 14 Sep. `withBench` adds bench at 80 kg with its own +2.5 kg rule.
 */
export async function squatBlock(
  db: Db,
  ctx: ServiceContext,
  {
    weeks: length = 8,
    phase = {},
    oneRm = 110,
    withTopSet = false,
    withBench = false,
  }: SquatBlockOptions = {},
) {
  const r = repositories(db);
  const day = 'Squat day';
  let builder = aPlan('plan')
    .withPhase({
      ...strength({ weeks: length, cycle: 2 }),
      defaultIncreaseType: 'fixed',
      defaultIncreaseValue: 5,
      defaultIncreaseValueLb: 10,
      ...phase,
    })
    .withWorkouts(day)
    .withExercises(day, [
      {
        skill: SQUAT,
        sets: [
          ...(withTopSet ? [topSet()] : []),
          ...sets(3, { repsMin: 5, repsMax: 5, loadPercent: 0.8 }),
        ],
      },
      ...(withBench
        ? [{ skill: BENCH, sets: sets(3, { repsMin: 5, repsMax: 5, loadPercent: 0.8 }) }]
        : []),
    ])
    .withSchedule({ A: { Mon: day, Wed: day, Fri: day }, B: { Mon: day, Wed: day, Fri: day } })
    .withOneRm(SQUAT, oneRm);
  if (withBench) builder = builder.withOneRm(BENCH, 80);
  await builder.build(db);
  if (withBench) {
    // AC-66: bench has its own +2.5 kg rule.
    await r.blueprints.insertIncreaseRule({
      id: 'bench-rule',
      phaseId: 'plan:block1',
      skillId: BENCH,
      increaseType: 'fixed',
      increaseValue: 2.5,
      increaseValueLb: 5,
      fallbackType: null,
      fallbackValue: null,
      fallbackValueLb: null,
    });
  }
  const started = await startPlan(db, { planId: 'plan', startDate: START }, ctx);
  if (!started.ok) throw new Error(started.reason);
}
