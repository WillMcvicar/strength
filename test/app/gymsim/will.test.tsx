// Persona: Will, an intermediate lifter on a 4-day upper/lower plan with top sets. See
// test/app/gymsim/PERSONAS.md and docs/GYM_TEST.md.
import { Phone } from './harness';

import { startPlan } from '@/services/startPlan';

import { idSequence } from '../../fixtures/ids';
import { aPlan, sets, strength, topSet } from '../../fixtures/plans';

jest.setTimeout(90_000);

let phone: Phone;
afterEach(async () => phone?.shutdown());

const dp = (n: number, repsMin: number, repsMax: number) =>
  sets(n, {
    loadType: 'double_progression',
    loadPercent: null,
    repsMin,
    repsMax,
    targetRpeMin: 8,
    targetRpeMax: 9,
  });
const backOff = (n: number, pct: number, reps: number) =>
  sets(n, { loadPercent: pct, repsMin: reps, repsMax: reps, targetRpeMin: 7, targetRpeMax: 8 });

async function willsPhone(): Promise<Phone> {
  const p = await Phone.install('will');
  await p.db.runAsync(
    "UPDATE settings SET disclaimer_ack_at = '2026-09-13T09:00:00Z', onboarding_completed_at = '2026-09-13T09:01:00Z'",
  );
  const built = await aPlan('will')
    .startingOn('2026-09-14')
    .withPhase(strength({ weeks: 12, cycle: 2 }))
    .withWorkouts('Upper Bench', 'Lower Squat', 'Upper Volume', 'Lower Deadlift')
    .withExercises('Upper Bench', [
      { skill: 'skill_bench_press', sets: [topSet(), ...backOff(3, 0.8, 5)] },
      { skill: 'skill_barbell_row', sets: dp(3, 8, 12) },
      { skill: 'skill_incline_dumbbell_press', sets: dp(3, 8, 12) },
      { skill: 'skill_triceps_pushdown', sets: dp(3, 10, 15) },
    ])
    .withExercises('Lower Squat', [
      { skill: 'skill_back_squat', sets: [topSet(), ...backOff(3, 0.8, 5)] },
      { skill: 'skill_romanian_deadlift', sets: dp(3, 8, 12) },
      { skill: 'skill_leg_curl', sets: dp(3, 10, 15) },
    ])
    .withExercises('Upper Volume', [
      { skill: 'skill_overhead_press', sets: backOff(4, 0.75, 6) },
      { skill: 'skill_dumbbell_curl', sets: dp(3, 10, 15) },
    ])
    .withExercises('Lower Deadlift', [
      { skill: 'skill_deadlift', sets: [topSet(), ...backOff(2, 0.8, 5)] },
      { skill: 'skill_leg_press', sets: dp(3, 10, 15) },
    ])
    .withSchedule({
      A: { Mon: 'Upper Bench', Tue: 'Lower Squat', Thu: 'Upper Volume', Fri: 'Lower Deadlift' },
      B: { Mon: 'Upper Bench', Tue: 'Lower Squat', Thu: 'Upper Volume', Fri: 'Lower Deadlift' },
    })
    .withOneRm('skill_back_squat', 140)
    .withOneRm('skill_bench_press', 110)
    .withOneRm('skill_deadlift', 210)
    .withOneRm('skill_overhead_press', 70)
    .build(p.db);
  const ctx = { today: '2026-09-13', now: '2026-09-13T09:05:00.000Z', newId: idSequence('will') };
  const started = await startPlan(p.db, { planId: built.planId, startDate: '2026-09-14' }, ctx);
  if (!started.ok) throw new Error(started.reason);
  return p;
}

test('Will: Monday upper session with a top set', async () => {
  phone = await willsPhone();
  phone.at('2026-09-14', '06:30');
  await phone.launch();
  // D-45 (6): the top set and its back-offs are two lines, not "4 × 1–3 · 97.5 kg".
  expect(phone.look('Monday 06:30, Today')).toContain(
    '[el: Bench press, top set of 1 to 3 reps, work up to 1 to 3 reps at RPE 8, 97.5 kilograms; then 3 sets of 5 reps, at RPE 7 to 8, 80 kilograms]',
  );
  await phone.tap('Start workout');
  phone.look('Session opened');
  await phone.tap('Got it');
  await phone.tap('More for Bench press');
  phone.look('Bench ⋯ menu');
  expect(phone.has('View history')).toBe(true); // DESIGN §7.6
  await phone.tap('Add warm-up set');
  phone.look('After adding a warm-up set');
  phone.note('Will decides logging warm-ups is too fiddly and deletes the row.');
  await phone.longPress('W');
  phone.look('Long-press menu on the warm-up');
  await phone.tap('Delete set');
  await phone.wait(8 * 60);
  phone.note('Top set: Will feels strong and loads 100 kg. He types 100 on the load keypad.');
  await phone.tap('Edit bench press top set load');
  phone.look('Load sheet for the top set');
  await phone.tap('1', 0);
  await phone.tap('0', 0);
  await phone.tap('0', 0);
  // D-45 (1): 100 replaces the pre-filled 97.5; it had read "97.5100 kg".
  expect(phone.look('Typed 100')).toContain('\n100 kg\n');
  await phone.tap('Save');
  await phone.tap('Edit bench press top set reps');
  await phone.tap(/Increase by/);
  await phone.tap('Save');
  await phone.tap('Mark bench press top set done');
  // D-45 (2): a top set's load never carries to its back-offs.
  const topSet = phone.look('Top set ticked');
  expect(topSet).toContain('[el: Bench press, top set, 100 kilograms, 2 reps');
  expect(topSet).toContain('[el: Bench press, set 2, 80 kilograms, 5 reps, not done]');
  await phone.tap('Got it');
  await phone.tap('RPE 8, your target');
  await phone.wait(240);
  await phone.asPlanned('Bench press', 180);

  // Rows: first time on this double-progression track, so no load. He types it once (D-45 (2)).
  await phone.enter('Edit barbell row set 1 load', '60');
  expect(phone.look('Row load typed once')).toContain(
    '[el: Barbell row, set 3, 60 kilograms, 8 reps, not done]',
  );
  for (const [n, reps] of [
    [1, 12],
    [2, 11],
    [3, 10],
  ] as const) {
    await phone.enter(`Edit barbell row set ${n} reps`, String(reps));
    await phone.tap(`Mark barbell row set ${n} done`);
    await phone.tap(/^RPE 9(,|$)/);
    await phone.wait(120);
  }
  phone.look('Rows done');

  phone.note('The incline bench is taken. Will swaps to dips.');
  await phone.tap('More for Incline dumbbell press');
  await phone.tap('Swap exercise');
  phone.look('Skill picker for the swap');
  await phone.tap('Dip');
  phone.look('After swapping to dips');
  await phone.asPlanned('Dip', 120);
  await phone.enter('Edit triceps pushdown set 1 load', '25');
  for (const n of [1, 2, 3]) {
    await phone.enter(`Edit triceps pushdown set ${n} reps`, '15');
    await phone.tap(`Mark triceps pushdown set ${n} done`);
    await phone.tap('RPE 8');
    await phone.wait(90);
  }
  await phone.tap('Effort 7 of 10');
  await phone.tap('Finish workout');
  phone.look('Monday summary');
  await phone.tap('Done');

  phone.note('Tuesday: Will is stuck at work and misses Lower Squat.');
  phone.at('2026-09-16', '07:00');
  await phone.launch();
  // AC-6, C-14: the missed workout comes first, with its three options; Wednesday is a rest day.
  const wednesday = phone.look('Wednesday morning, the day after missing Lower Squat');
  expect(wednesday).toContain('You missed Lower Squat (Tue 15 Sep)');
  for (const option of [
    'Do now and push the rest back',
    'Move this one only',
    'Skip Lower Squat',
  ]) {
    expect(phone.has(option)).toBe(true);
  }
  phone.note(
    'Will keeps his week as it is: Friday is a leg day anyway. He skips Lower Squat (FR-4.12).',
  );
  await phone.tap('Skip Lower Squat');
  phone.look('Skip confirmation');
  await phone.tap('Skip workout');
  const afterSkip = phone.look('Wednesday after skipping');
  expect(afterSkip).not.toContain('You missed');

  phone.at('2026-09-17', '06:30');
  await phone.launch();
  phone.look('Thursday: Upper Volume');
  await phone.tap('Start workout');
  await phone.asPlanned('Overhead press', 150);
  await phone.enter('Edit dumbbell curl set 1 load', '12');
  for (const n of [1, 2, 3]) {
    await phone.tap(`Mark dumbbell curl set ${n} done`);
    await phone.tap('Skip RPE');
    await phone.wait(60);
  }
  await phone.tap('Finish workout');
  await phone.tap('Done');

  phone.note('Friday: Will misses Lower Deadlift too.');
  phone.at('2026-09-19', '10:00');
  await phone.launch();
  // D-45 (5): a rest Saturday is still week 1, as the strip under the header shows.
  const saturday = phone.look('Saturday, Today');
  expect(saturday).toContain('Week 1 of 12');
  expect(saturday).not.toContain('Week 2 of 12');
  // Friday's miss is offered on its own; he leaves it there for now.
  expect(saturday).toContain('You missed Lower Deadlift (Fri 18 Sep)');
  await phone.open('/week');
  phone.look('Saturday, Week tab');

  phone.at('2026-09-21', '06:30');
  await phone.launch();
  phone.look('Monday week 2, Today');
  await phone.tap('Start workout');
  phone.look('Monday week 2, session');

  phone.note(
    "Will remembers last week's rows were 62.5 kg, not 60. He leaves the session to fix it.",
  );
  await phone.tap('Close workout');
  phone.look('Close menu');
  await phone.tap('Save and exit');
  phone.look('Today with the session saved');
  await phone.open('/more');
  phone.look('More tab');
  await phone.tap(/History/);
  phone.look('History');
  await phone.tap(/Upper Bench/);
  phone.look('Session detail, Upper Bench week 1');
  await phone.tap(/^Edit/);
  phone.look('Editing the past session');
  for (const n of [1, 2, 3]) await phone.enter(`Edit barbell row set ${n} load`, '62.5');
  await phone.tap('Done editing');
  phone.look('Back on session detail after the edit');
  await phone.launch(); // launch rule 4 reopens the session in progress
  phone.look('Resumed week 2 session');
  await phone.open('/plan/will/overview');
  phone.look('Plan overview');
  await phone.open('/week');
  await phone.tap(/Tuesday 22 September/);
  expect(phone.look('Workout detail for tomorrow')).toMatch(
    /\[el: Back squat, top set of 1 to 3 reps, .*; then 3 sets of 5 reps, /,
  );
});
