// Persona: Sam, a beginner. See test/app/gymsim/PERSONAS.md and docs/GYM_TEST.md.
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
