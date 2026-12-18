// The Plan builder and Plan Detail through their real screens (DESIGN §7.9, §7.10; FR-2.4–2.7,
// FR-2.9, FR-2.11, FR-2.12, FR-3.3b, C-5, D-23, D-48), on the gym-test harness: a migrated
// in-memory database, a fake clock and a fake router.
import { Phone } from './gymsim/harness';

jest.setTimeout(120_000);

let phone: Phone;
afterEach(async () => phone?.shutdown());

const planIdOf = (route: string) => /^\/plan\/([^/?]+)/.exec(route)![1]!;

async function onboarded(): Promise<Phone> {
  const p = await Phone.install('builder');
  p.at('2026-09-12', '10:00'); // a Saturday
  await p.launch();
  await p.tap('I understand');
  await p.launch();
  await p.tap('Next');
  await p.tap('Next');
  return p;
}

/** Adds a workout from the builder and lands in its editor. */
async function addWorkout(p: Phone, name: string) {
  await p.tap('Add workout');
  await p.type('New workout’s name', name);
  await p.tap('Create workout');
}

async function addExercise(p: Phone, search: string, name: string) {
  await p.tap('Add exercise');
  await p.type('Search exercises', search);
  await p.tap(name);
}

describe('FR-2.4 Building a plan from scratch', () => {
  it('starts a draft with one 12-week phase and two empty cycle weeks', async () => {
    phone = await onboarded();
    await phone.tap('Build a plan');
    expect(phone.route).toMatch(/^\/plan\/[^/]+\/builder$/);
    const screen = phone.look('A new plan');
    expect(screen).toContain('[button: Plan name: My plan. Rename]');
    expect(screen).toContain('[button: Training, 12 weeks · 2-week cycle. Edit phase]');
    expect(screen).toContain('Training · workouts');
    expect(screen).toContain('No workouts this week yet.');
    expect(screen).toContain('12 training weeks = 6 cycles');
  });

  it('builds workouts with sets, schedules them, adds a deload and sets up the plan', async () => {
    phone = await onboarded();
    await phone.tap('Build a plan');
    const planId = planIdOf(phone.route);

    await phone.tap('Plan name: My plan. Rename');
    await phone.type('Plan name', 'Upper lower');
    await phone.tap('Rename');
    expect(phone.has('Plan name: Upper lower. Rename')).toBe(true);

    // A lower-body workout: squat with a top set, and a double-progression curl.
    await addWorkout(phone, 'Lower');
    expect(phone.route).toMatch(new RegExp(`^/plan/${planId}/builder/`));
    await addExercise(phone, 'squat', 'Back squat');
    let screen = phone.look('Squat added');
    expect(screen).toContain('[button: 3 sets: 5 reps · 75% TM · RPE 7–8. Edit]');

    await phone.tap('3 sets: 5 reps · 75% TM · RPE 7–8. Edit');
    await phone.tap('Increase load, % of TM');
    await phone.tap('Increase load, % of TM');
    await phone.tap('Increase sets');
    await phone.tap('Save');
    expect(phone.has('4 sets: 5 reps · 80% TM · RPE 7–8. Edit')).toBe(true);

    await phone.tap('More for Back squat');
    await phone.tap('Add top set');
    screen = phone.look('Top set added');
    expect(screen).toContain('[button: Top set: 1–3 reps · 97.5% TM · RPE 8. Edit]');

    await addExercise(phone, 'curl', 'Dumbbell curl');
    expect(phone.has('3 sets: 8–12 reps · double progression · RPE 7–9. Edit')).toBe(true);
    await phone.back();

    await addWorkout(phone, 'Upper');
    await addExercise(phone, 'bench', 'Bench press');
    await phone.back();

    // Week A: Lower on Monday, Upper on Thursday; week B the same.
    await phone.tap('Add a day to Week A');
    await phone.tap('Monday');
    await phone.tap('Lower');
    await phone.tap('Add a day to Week A');
    await phone.tap('Thursday');
    await phone.tap('Upper');
    await phone.tap('Copy week');
    await phone.tap('Copy to Week B');
    screen = phone.look('Scheduled');
    expect(screen).toContain('[button: Lower, 2 exercises, Mon in week A, Mon in week B]');
    expect(screen).toContain('[button: Upper, 1 exercise, Thu in week A, Thu in week B]');

    // A deload after week 6 splits the phase (FR-2.11, AC-57).
    await phone.tap('Add deload');
    await phone.tap('After a week');
    await phone.tap('Insert deload');
    screen = phone.look('Deload added');
    expect(screen).toContain('13 weeks');
    expect(screen).toContain('weeks 1–6 · cycles 1–3');
    expect(screen).toContain('[button: Deload, week 7. Edit deload]');
    expect(screen).toContain('weeks 8–13 · cycles 4–6');

    await phone.tap('Save and set up');
    expect(phone.route).toBe(`/plan/${planId}/setup`);
    await phone.tap('Next');
    await phone.tap('Next');
    await phone.type('Back squat one rep max in kg', '100');
    await phone.type('Bench press one rep max in kg', '80');
    await phone.tap(/^Start plan/);
    expect(phone.route).toBe('/');
    expect((await phone.repos.plans.get(planId))?.status).toBe('active');

    // Plan Detail from Today's ribbon. Before the first workout the 1RMs can change (FR-3.3b).
    phone.at('2026-09-13', '20:00');
    await phone.launch();
    await phone.tap(/^Phase 1 of 3, Training/);
    expect(phone.route).toBe(`/plan/${planId}`);
    screen = phone.look('Plan Detail');
    expect(phone.has('Status: Active')).toBe(true);
    expect(screen).toContain('[button: Training, Weeks 1–6 · 2-week cycle · Review every cycle]');
    expect(screen).toContain('[button: Deload, Week 7 · Deload]');
    expect(screen).toContain('You can change these until you log your first workout');
    await phone.tap('Back squat: 1RM 100 kg, training max 90 kg. Change 1RM');
    for (const key of ['1', '0', '5']) await phone.tap(key);
    await phone.tap('Save');
    expect(phone.has('Back squat: 1RM 105 kg, training max 94.5 kg. Change 1RM')).toBe(true);
    expect(phone.has('Push back')).toBe(true);

    // After the start, a day can be added (C-5), but not moved to another weekday (D-23).
    await phone.tap('Edit plan');
    screen = phone.look('Builder after the start');
    expect(screen).toContain('[button: Monday (disabled)]');
    expect(screen).not.toContain('Add deload');
    expect(screen).toContain('Added days start next week.');
    await phone.tap('Add a day to Week A');
    await phone.tap('Saturday');
    await phone.tap('Upper');
    expect(phone.has('Upper, 1 exercise, Thu and Sat in week A, Thu in week B')).toBe(true);
    const saturdays = (await phone.repos.plannedWorkouts.listByPlan(planId)).filter(
      (w) => new Date(`${w.scheduledDate}T12:00:00Z`).getUTCDay() === 6,
    );
    // C-5: a day added after the start begins after the current week. The plan's first workout
    // is tomorrow, so no week has begun yet and the new day starts in week 1 (D-48).
    expect(saturdays.map((w) => w.scheduledDate).slice(0, 2)).toEqual(['2026-09-19', '2026-10-03']);
    // A started plan is deleted from Plan Detail, not here.
    expect(phone.has('Delete plan')).toBe(false);
    await phone.tap('Done');
    expect(phone.route).toBe(`/plan/${planId}`);
  });
});

describe('FR-4.16 Deleting a plan (§7.9)', () => {
  it('D-48: opens a draft from My plans in the builder, and deletes it there', async () => {
    phone = await onboarded();
    await phone.tap('Pick a plan');
    await phone.tap('Build a plan');
    const planId = planIdOf(phone.route);
    await phone.back();
    await phone.tap('My plan, Draft · 12 weeks');
    expect(phone.route).toBe(`/plan/${planId}/builder`);

    await phone.tap('Delete plan');
    expect(phone.has('Delete My plan?')).toBe(true);
    expect(phone.has('Your history and PRs are kept.')).toBe(true);
    await phone.tap('Delete plan', 1);
    expect(phone.route).toBe('/plans');
    expect(await phone.repos.plans.get(planId)).toBeNull();
  });
});
