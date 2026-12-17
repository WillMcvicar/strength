// Persona: Sam, a beginner. See test/app/gymsim/PERSONAS.md and docs/GYM_TEST.md.
import { toKg } from '@/core';
import { acknowledgeDisclaimer } from '@/services/acknowledgeDisclaimer';
import { completeOnboarding } from '@/services/completeOnboarding';
import { createPlanFromTemplate } from '@/services/createPlanFromTemplate';
import { startPlan } from '@/services/startPlan';

import { idSequence } from '../../fixtures/ids';
import { days, weeks } from '../../fixtures/reviews';
import { logAndFinish, logDay, START } from '../../fixtures/sessions';
import { Phone } from './harness';

jest.setTimeout(60_000);

let phone: Phone;
afterEach(async () => phone?.shutdown());

test('Sam installs midweek and sets up Beginner Strength', async () => {
  phone = await Phone.install('sam');
  phone.at('2026-09-16', '19:30'); // a Wednesday evening

  await phone.launch();
  phone.look('First launch');
  await phone.tap('I understand');
  await phone.launch(); // the root layout's guard flips to onboarding
  phone.look('Onboarding 1');
  await phone.tap('Pounds');
  await phone.tap('Next');
  phone.look('Onboarding 2');
  await phone.tap('Next');
  phone.look('Onboarding 3');
  await phone.tap('Pick a plan');
  phone.look('Plans tab');
  await phone.tap(/Beginner Strength/);
  phone.look('Template detail');
  await phone.tap('Use this template');
  phone.look('Setup step 1: start date');
  phone.note('Sam wants to start tonight, Wednesday, not next Monday.');
  for (let i = 0; i < 5; i++) await phone.tap('A day earlier');
  phone.look('Start date moved to today');
  await phone.tap('Next');
  phone.look('Setup step 2: training days');
  await phone.tap('Next');
  // D-45 (8): Sam has never tested a max, so step 3 says a guess is fine.
  expect(phone.look('Setup step 3: 1RMs')).toContain(
    'Not sure? A cautious guess is fine. You can change it until you log your first workout, and at each cycle review.',
  );
  await phone.type('Bench press one rep max in lb', '135');
  await phone.type('Overhead press one rep max in lb', '95');
  phone.look('Bench and OHP typed');
  await phone.tap("Don't know it? Estimate it for me", 0);
  phone.look('Estimate: step 1');
  await phone.tap('Next', 0);
  phone.look('Estimate: step 2');
  await phone.type('Test set weight in lb', '135');
  await phone.tap('Next', 0);
  // D-45 (7): a set that went too well has an answer, and gets the §3.5 guidance.
  phone.look('Estimate: step 3');
  expect(phone.has('6 or more')).toBe(true);
  expect(phone.has('Under 7')).toBe(true);
  await phone.tap('5');
  await phone.tap('8', 0);
  await phone.tap('Next', 0);
  phone.look('Estimate: step 4');
  await phone.tap('Use this');
  await phone.type('Deadlift one rep max in lb', '185');
  phone.look('All 1RMs in');
  await phone.tap(/^Start plan/);
  phone.look('Today after starting, Wednesday evening');
  await phone.tap('Start workout');
  phone.look('Session opened');
  await phone.wait(5 * 60);
  await phone.tap('Mark deadlift set 1 done');
  phone.look('Deadlift set 1 ticked');
  await phone.tap('Got it');
  await phone.tap('RPE 7');
  phone.look('RPE 7 picked for set 1');
  await phone.wait(3 * 60);
  await phone.tap('Mark deadlift set 2 done');
  await phone.tap('RPE 8, your target');
  await phone.wait(3 * 60);
  phone.note('Set 3: Sam only gets 3 reps. He taps the reps to fix them.');
  await phone.tap('Edit deadlift set 3 reps');
  phone.look('Reps sheet for set 3');
  await phone.tap('3', 0);
  // D-45 (1): the first key replaces the pre-filled 5, so this is 3 reps, not 53.
  expect(phone.look('Typed 3 on the keypad')).toContain('3 reps');
  await phone.tap('Save');
  await phone.tap('Mark deadlift set 3 done');
  await phone.tap('RPE 10');
  expect(phone.look('Set 3 done with 3 reps @ 10')).toContain(
    '[el: Deadlift, set 3, 135 pounds, 3 reps, done at RPE 10]',
  );
  await phone.wait(5 * 60);
  phone.look('Five minutes after the rest ended');
  for (let n = 1; n <= 5; n++) {
    await phone.tap(`Mark overhead press set ${n} done`);
    await phone.tap('RPE 8, your target');
    await phone.wait(150);
  }
  phone.note('Lat pulldown: Sam has never used the machine and ticks set 1 without a weight.');
  await phone.tap('Mark lat pulldown set 1 done');
  // D-45 (3): the message sits above the rest bar, not at the top of the list he scrolled past.
  expect(phone.look('Lat pulldown ticked with no load')).toMatch(
    /Enter the weight you used\.\nRest /,
  );
  await phone.tap('Edit lat pulldown set 1 load');
  await phone.tap('7', 0);
  await phone.tap('0', 0);
  await phone.tap('Save');
  await phone.tap('Mark lat pulldown set 1 done');
  // D-45 (2): the 70 lb he typed on set 1 carried to the sets still to do.
  const pulldown = phone.look('Lat pulldown set 1 done at 70 lb');
  expect(pulldown).toContain('[el: Lat pulldown, set 2, 70 pounds, 8 reps, not done]');
  expect(pulldown).toContain('[el: Lat pulldown, set 3, 70 pounds, 8 reps, not done]');
  await phone.tap('Skip RPE');
  for (const n of [2, 3]) {
    await phone.wait(90);
    await phone.tap(`Mark lat pulldown set ${n} done`);
    await phone.tap('Skip RPE');
  }
  await phone.tap('Effort 8 of 10');
  await phone.tap('Finish workout');
  // D-45 (4): finished straight after the last set, so the end time needs no note.
  expect(phone.look('Summary')).not.toContain('Ended at');
  await phone.tap('Done');
  phone.look('Today after the first workout');

  phone.at('2026-09-17', '07:45');
  await phone.launch();
  phone.look('Thursday morning (rest day)');

  phone.at('2026-09-18', '18:10');
  await phone.launch();
  phone.look('Friday: Full body A');
  await phone.tap('Start workout');
  phone.look('Friday session opened');
  await phone.open('/week');
  phone.look('Week tab with a session in progress');
});

test('Sam finishes his second cycle and takes the suggested increase', async () => {
  phone = await Phone.install('sam-review');
  // Weeks 1–4 of Beginner Strength from Monday 14 September, in pounds, logged as planned.
  const ctx = { today: '2026-09-13', now: '2026-09-13T09:00:00.000Z', newId: idSequence('sam') };
  await acknowledgeDisclaimer(phone.db, ctx);
  await completeOnboarding(phone.db, 'lb', ctx);
  const created = await createPlanFromTemplate(
    phone.db,
    { templateId: 'tpl_beginner_strength' },
    ctx,
  );
  if (!created.ok) throw new Error('no template');
  const planId = created.planId;
  const pounds: Record<string, number> = {
    skill_back_squat: 185,
    skill_bench_press: 135,
    skill_overhead_press: 95,
    skill_deadlift: 225,
  };
  const oneRms = Object.fromEntries(
    (await phone.repos.plans.skills(planId)).map((s) => [
      s.skillId,
      toKg(pounds[s.skillId] ?? 100, 'lb'),
    ]),
  );
  const started = await startPlan(phone.db, { planId, startDate: START, oneRms }, ctx);
  if (!started.ok) throw new Error(started.reason);
  // Accessories have no load until their first log (double progression, FR-3.15).
  const lb = (n: number) => ({ loadKg: toKg(n, 'lb') });
  const accessories = {
    skill_barbell_row: lb(95),
    skill_lat_pulldown: lb(70),
    skill_dumbbell_curl: lb(20),
    skill_leg_curl: lb(50),
  };
  for (const date of weeks(1, 2)) await logAndFinish(phone.db, planId, date, ctx, accessories);

  phone.at('2026-09-26', '09:00'); // Saturday after cycle 1
  await phone.launch();
  expect(phone.look('Saturday: the cycle 1 review is waiting')).toContain(
    'Your Cycle 1 review is ready.',
  );
  await phone.tap('Review');
  const review1 = phone.look('Cycle 1 review');
  expect(review1).toContain('Well done — Cycle 1 complete!');
  expect(review1).toContain('6 of 6 sessions');
  // C-8: a pound user's fixed rules are the pound values.
  expect(review1).toContain('1RM 185 → 195 lb');
  expect(review1).toContain('+10 lb rule');
  expect(review1).toContain('1RM 135 → 140 lb');
  expect(review1).toContain('+5 lb rule');
  expect(review1).toContain('Tip: Your first cycle review');
  await phone.tap('Got it');
  phone.note('Sam wants to think about it, and leaves it for later.');
  await phone.tap('Later');
  expect(phone.look('Today with the review still waiting')).toContain(
    'Your Cycle 1 review is ready.',
  );
  await phone.tap('Review');
  phone.note('He decides the first cycle was a settling-in fortnight and keeps everything.');
  await phone.tap('Keep all current');
  expect(phone.look('Today after keeping cycle 1')).not.toContain('review is ready');

  // Cycle 2: weeks 3–4. Friday's workout is the one that finishes it.
  for (const date of [...weeks(3, 3), ...days(4).slice(0, 2)]) {
    await logAndFinish(phone.db, planId, date, ctx, accessories);
  }
  const monday3 = await phone.repos.plannedWorkouts.listByPlan(planId);
  const cycle2Squat = (
    await phone.repos.sessions.exercises(
      monday3.find((w) => w.scheduledDate === days(3)[0])!.sessionId!,
    )
  )[0]!;
  expect(cycle2Squat.sets.map((s) => s.prescribedLoadKg)).toEqual(Array(5).fill(toKg(135, 'lb')));

  phone.at(days(4)[2]!, '18:00');
  await logDay(phone.db, planId, days(4)[2]!, ctx, accessories);
  await phone.launch(); // the workout in progress reopens (§7.1)
  phone.look('Friday: every set logged');
  await phone.tap('Finish workout');
  phone.look('Summary');
  await phone.tap('Done');
  // §7.7: the session finished the cycle, so Done leads into its review.
  const review2 = phone.look('Cycle 2 review, straight from the summary');
  expect(review2).toContain('Well done — Cycle 2 complete!');
  expect(review2).toContain('1RM 185 → 195 lb');
  expect(review2).not.toContain('Tip: Your first cycle review');
  await phone.tap('Increase all');
  expect(phone.look('Today after the increase')).not.toContain('review is ready');

  // One history row for the squat, effective from cycle 3's first week (week 5).
  const rows = (await phone.repos.oneRepMax.listByPlan(planId)).filter(
    (h) => h.source === 'cycle_review' && h.skillId === 'skill_back_squat',
  );
  expect(rows).toEqual([expect.objectContaining({ effectiveFromWeekIndex: 5 })]);

  // Cycle 3's 80% squat: 195 lb → TM 175.5 → 140.4 → 140 lb, up from 135.
  phone.at(days(5)[0]!, '17:00');
  await phone.launch();
  expect(phone.look('Monday of cycle 3')).toContain(
    '[el: Back squat, 5 sets of 5 reps, at RPE 7 to 8, 140 pounds]',
  );
  await phone.open(`/plan/${planId}/overview`);
  expect(phone.look('Plan overview: 1RMs')).toContain(
    'Back squat: 1RM 195 lb, training max 175.5 lb',
  );
});
