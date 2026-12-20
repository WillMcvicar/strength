// The Skill Library through its real screens (DESIGN §7.13; FR-1.3–1.6, FR-1.9, FR-1.10, D-16,
// D-49), on the gym-test harness: a migrated in-memory database, a fake clock and a fake router.
import { Phone } from './gymsim/harness';

jest.setTimeout(120_000);

let phone: Phone;
afterEach(async () => phone?.shutdown());

async function onboarded(): Promise<Phone> {
  const p = await Phone.install('library');
  p.at('2026-09-14', '17:00'); // a Monday
  await p.launch();
  await p.tap('I understand');
  await p.launch();
  await p.tap('Next');
  await p.tap('Next');
  await p.tap('Skip for now');
  return p;
}

async function landmineId(p: Phone): Promise<string> {
  const [skill] = await p.repos.skills.search({ query: 'landmine', includeArchived: true });
  return skill!.id;
}

describe('FR-1.3 A custom exercise', () => {
  it('is created, found by a secondary muscle, logged, then edited with its tracking locked (AC-60)', async () => {
    phone = await onboarded();
    await phone.open('/library');
    await phone.type('Search exercises', 'landmine');
    expect(phone.has('No exercises match. Try another search or filter.')).toBe(true);

    // Create it: a muscle and equipment are needed first.
    await phone.tap('New exercise');
    expect(phone.route).toBe('/library/new');
    expect(phone.look('New exercise')).toContain('[button: Create exercise (disabled)]');
    await phone.type('Name', 'Landmine press');
    await phone.tap('Shoulders');
    await phone.tap('Triceps', 1); // the secondary muscles come after the primary
    await phone.tap('Barbell');
    await phone.tap('Create exercise');
    expect(phone.route).toBe('/library');

    // D-49: a muscle filter finds it by its secondary muscle.
    await phone.type('Search exercises', '');
    await phone.tap('Triceps');
    expect(phone.look('Triceps filter')).toContain(
      '[button: Landmine press, Shoulders, Barbell, Custom]',
    );

    // D-49: names are unique.
    await phone.tap('New exercise');
    await phone.type('Name', 'back  SQUAT');
    await phone.tap('Quads');
    await phone.tap('Barbell');
    await phone.tap('Create exercise');
    expect(phone.has('You already have Back squat.')).toBe(true);
    await phone.back();

    // Log it outside a plan, finding it in the picker by its muscle.
    await phone.open('/');
    await phone.tap('Log a workout without a plan');
    await phone.tap('+ Add exercise');
    await phone.tap('Shoulders');
    await phone.tap('Landmine press');
    await phone.enter('Edit landmine press set 1 load', '40');
    await phone.enter('Edit landmine press set 1 reps', '8');
    await phone.tap('Mark landmine press set 1 done');
    if (phone.has('Skip RPE')) await phone.tap('Skip RPE');
    await phone.tap('Finish workout');
    if (phone.has('Finish anyway?')) await phone.tap('Finish workout', -1);
    await phone.tap('Done');

    // AC-60: tracking type and load convention are locked with an explanation.
    const id = await landmineId(phone);
    await phone.open('/library');
    await phone.type('Search exercises', 'landmine');
    await phone.tap('Landmine press');
    expect(phone.route).toBe(`/library/${id}`);
    const editor = phone.look('Landmine press after logging');
    expect(editor).toContain('[radio: Weight and reps (checked, disabled, selected)]');
    expect(editor).toContain('[radio: Reps only (disabled)]');
    expect(editor).toContain('[radio: Total (checked, disabled, selected)]');
    expect(editor).toContain(
      'Can’t change after logging. Past workouts keep how they were logged.',
    );

    // The other fields can still change.
    await phone.type('Name', 'Landmine press (half-kneeling)');
    await phone.tap('Unilateral (one side at a time)');
    await phone.tap('Main lift');
    await phone.type('Load increment in kg', '1.25');
    await phone.tap('Save');
    expect(phone.route).toBe('/library');
    expect(await phone.repos.skills.get(id)).toMatchObject({
      name: 'Landmine press (half-kneeling)',
      trackingType: 'weight_reps',
      loadConvention: 'total',
      isUnilateral: true,
      isMainLift: true,
      loadIncrementKg: 1.25,
    });

    // Past sessions display as they were logged (FR-1.10).
    const [session] = await phone.repos.sessions.completedWithSkill(id, 1);
    const [logged] = await phone.repos.sessions.exercises(session!.id);
    expect(logged!.exercise).toMatchObject({ isUnilateral: false, isMainLift: false });
    await phone.open(`/history/${session!.id}`);
    const history = phone.look('The logged workout');
    expect(history).toContain(
      '[el: Landmine press (half-kneeling), set 1, 40 kilograms, 8 reps, done]',
    );
    // Its volume still counts one side: the skill is unilateral now, but wasn't when logged.
    expect(history).toContain('[el: 1 set, 320 kilograms lifted]');
  });

  it('FR-1.5: archiving hides it from the library and pickers; Show archived brings it back', async () => {
    phone = await onboarded();
    await phone.open('/library');
    await phone.tap('New exercise');
    await phone.type('Name', 'Landmine press');
    await phone.tap('Shoulders');
    await phone.tap('Barbell');
    await phone.tap('Create exercise');
    const id = await landmineId(phone);

    await phone.open(`/library/${id}`);
    await phone.tap('Archive');
    expect(phone.has('Archived: hidden from pickers. History and plans keep it.')).toBe(true);
    await phone.back();
    await phone.type('Search exercises', 'landmine');
    expect(phone.has('No exercises match. Try another search or filter.')).toBe(true);
    await phone.tap('Show archived');
    expect(phone.look('Show archived')).toContain(
      '[button: Landmine press, Shoulders, Barbell, Custom, Archived]',
    );

    await phone.tap('Landmine press');
    await phone.tap('Unarchive');
    expect(await phone.repos.skills.get(id)).toMatchObject({ isArchived: false });
  });
});

describe('D-49 A built-in exercise', () => {
  it('shows its details read-only and changes only its increments', async () => {
    phone = await onboarded();
    await phone.open('/library');
    await phone.type('Search exercises', 'back squat');
    await phone.tap('Back squat');
    expect(phone.route).toBe('/library/skill_back_squat');
    const screen = phone.look('Back squat');
    expect(screen).toContain(
      'A built-in exercise. You can change its load increments, or archive it.',
    );
    expect(screen).not.toContain('⌨ Name');
    expect(screen).toContain('⌨ Load increment in kg: ""');

    await phone.type('Load increment in kg', '5');
    await phone.type('Load increment in lb', '10');
    await phone.tap('Save');
    expect(await phone.repos.skills.get('skill_back_squat')).toMatchObject({
      name: 'Back squat',
      loadIncrementKg: 5,
      loadIncrementLb: 10,
    });
  });

  it('D-49: a custom exercise in a draft plan keeps its tracking until it leaves the plan', async () => {
    phone = await onboarded();
    await phone.open('/library');
    await phone.tap('New exercise');
    await phone.type('Name', 'Landmine press');
    await phone.tap('Shoulders');
    await phone.tap('Barbell');
    await phone.tap('Create exercise');
    const id = await landmineId(phone);

    await phone.open('/plans');
    await phone.tap('Build a plan');
    await phone.tap('Add workout');
    await phone.type('New workout’s name', 'Push');
    await phone.tap('Create workout');
    await phone.tap('Add exercise');
    await phone.type('Search exercises', 'landmine');
    await phone.tap('Landmine press');
    const workout = phone.route;

    await phone.open(`/library/${id}`);
    const locked = phone.look('Landmine press in a plan');
    expect(locked).toContain(
      'Can’t change while My plan uses it. Take it out of the plan’s workouts first.',
    );
    expect(locked).toContain('[radio: Reps only (disabled)]');

    // Out of the plan's workouts, its tracking can change again.
    await phone.open(workout);
    await phone.tap('More for Landmine press');
    await phone.tap('Remove exercise');
    await phone.tap('Remove exercise', -1);
    await phone.open(`/library/${id}`);
    const free = phone.look('Landmine press out of the plan');
    expect(free).not.toContain('Can’t change while');
    expect(free).toContain('[radio: Reps only]');
    await phone.tap('Reps only');
    await phone.tap('Save');
    expect(await phone.repos.skills.get(id)).toMatchObject({ trackingType: 'reps_only' });
  });
});
