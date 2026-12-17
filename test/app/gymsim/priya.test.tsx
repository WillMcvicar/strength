// Persona: Priya, a busy parent who trains when she can. See test/app/gymsim/PERSONAS.md and
// docs/GYM_TEST.md.
import { Phone } from './harness';

jest.setTimeout(90_000);

let phone: Phone;
afterEach(async () => phone?.shutdown());

async function onboarded(): Promise<Phone> {
  const p = await Phone.install('priya');
  p.at('2026-09-13', '21:00'); // Sunday night
  await p.launch();
  await p.tap('I understand');
  await p.launch();
  await p.tap('Next');
  await p.tap('Next');
  await p.tap('Pick a plan');
  await p.tap(/Beginner Hypertrophy/);
  await p.tap('Use this template');
  await p.tap('Next');
  await p.tap('Next');
  for (const [lift, kg] of [
    ['Back squat', '80'],
    ['Bench press', '50'],
    ['Deadlift', '100'],
    ['Overhead press', '35'],
  ] as const) {
    if (p.has(`${lift} one rep max in kg`)) await p.type(`${lift} one rep max in kg`, kg);
  }
  p.look('Setup step 3 filled');
  await p.tap(/^Start plan/);
  return p;
}

test('Priya: interrupted sessions, a discard, an overnight session and a hotel gym', async () => {
  phone = await onboarded();

  phone.at('2026-09-14', '12:15'); // Monday lunch break
  await phone.launch();
  phone.look('Monday lunchtime, Today');
  await phone.tap('Start workout');
  phone.look('Monday session');
  await phone.tap('Mark back squat set 1 done');
  await phone.tap(/your target/);
  await phone.wait(120);
  await phone.tap('Mark back squat set 2 done');
  phone.note(
    'Her phone dies before she picks an RPE for set 2. She charges it and reopens the app.',
  );
  await phone.wait(15 * 60);
  await phone.launch();
  phone.look('Relaunch after the phone died');
  await phone.asPlanned('Back squat', 90);
  await phone.asPlanned('Bench press', 90);
  for (const ex of ['barbell row', 'dumbbell curl']) {
    // D-45 (2): one load typed on set 1 fills the sets still to do.
    await phone.enter(`Edit ${ex} set 1 load`, ex === 'barbell row' ? '30' : '6');
    for (const n of [1, 2, 3]) {
      await phone.tap(`Mark ${ex} set ${n} done`);
      await phone.tap('Skip RPE');
      await phone.wait(60);
    }
  }
  await phone.tap('Finish workout');
  await phone.tap('Done');

  phone.at('2026-09-16', '18:00'); // Wednesday
  await phone.launch();
  await phone.tap('Start workout');
  phone.note('Two minutes in, her toddler needs her. She abandons the workout.');
  await phone.wait(120);
  await phone.tap('Close workout');
  phone.look('Close menu');
  await phone.tap('Discard workout');
  phone.look('Discard confirmation');
  await phone.tap(/^Discard/);
  phone.look('Today after discarding');

  phone.at('2026-09-16', '20:40');
  await phone.launch();
  await phone.tap('Start workout');
  await phone.asPlanned('Deadlift', 120);
  phone.note('After the deadlifts she is too tired to finish. Save and exit, then bed.');
  await phone.tap('Close workout');
  await phone.tap('Save and exit');

  phone.at('2026-09-17', '07:00'); // Thursday morning
  await phone.launch();
  phone.look('Thursday 07:00 relaunch, a session from last night');
  await phone.tap('Finish workout');
  phone.look('Finish with sets not done');
  await phone.tap('Finish workout', -1);
  // D-45 (4): the session ends at her last set, not 10 hours later, and the summary says so.
  const overnight = phone.look('Summary of the overnight session');
  expect(overnight).toContain('Full body B · 6 min');
  expect(overnight).toMatch(/Ended at \S+, your last set/);
  await phone.tap('Done');
  phone.look('Thursday Today after finishing');
  await phone.open('/week');
  phone.look('Week tab Thursday');

  phone.at('2026-09-19', '08:00'); // Saturday, a hotel gym
  await phone.launch();
  await phone.tap('Log a workout without a plan');
  phone.look('Ad-hoc workout opened');
  await phone.tap('+ Add exercise');
  await phone.type('Search exercises', 'lunge');
  phone.look('Skill picker searching lunge');
  await phone.tap('Walking lunge');
  phone.look('Walking lunge added');
  await phone.enter('Edit walking lunge set 1 load', '10');
  await phone.enter('Edit walking lunge set 1 reps', '12');
  await phone.tap('Mark walking lunge set 1 done');
  if (phone.has('Skip RPE')) await phone.tap('Skip RPE');
  await phone.tap('Add a set to Walking lunge'); // D-41(3): the button names its exercise
  expect(phone.look('After + Add set')).toContain('[el: Walking lunge, set 2,');
  await phone.tap('Finish workout');
  if (phone.has('Finish anyway?')) await phone.tap('Finish workout', -1);
  phone.look('Ad-hoc summary');
  await phone.tap('Done');
  phone.look('Saturday Today after the hotel workout');
});
