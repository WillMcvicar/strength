// Release hardening (docs/BUILD_PLAN.md Slice 15): the app's main flows with no network (AC-9),
// and an accessibility check of every screen (§7.17), both on the gym-test harness. A phone is
// still the real test of either: docs/RELEASE_CHECKLIST.md.
import { auditControls, mockFiles, Phone } from './gymsim/harness';

import { render } from '@testing-library/react-native';
import { Pressable, Text } from 'react-native';

import { serviceContext } from '@/features/serviceContext';
import { loadSamplePlan } from '@/services/dev/loadSamplePlan';

import { idSequence } from '../fixtures/ids';
import { weeks } from '../fixtures/reviews';
import { logAndFinish } from '../fixtures/sessions';

jest.setTimeout(180_000);

const VALUES = {
  skill_barbell_row: { reps: 10, loadKg: 60, rpe: 8 },
  skill_lat_pulldown: { reps: 10, loadKg: 50, rpe: 8 },
};
const logCtx = {
  today: '2026-09-14',
  now: '2026-09-14T09:00:00.000Z',
  newId: idSequence('release'),
};

let phone: Phone;
afterEach(async () => phone?.shutdown());

describe('AC-9 Offline', () => {
  const calls: string[] = [];
  const real = {
    fetch: globalThis.fetch,
    XMLHttpRequest: globalThis.XMLHttpRequest,
    WebSocket: globalThis.WebSocket,
  };
  const offline = (name: string) =>
    function () {
      calls.push(name);
      throw new TypeError('Network request failed');
    };

  beforeEach(() => {
    calls.length = 0;
    Object.assign(globalThis, {
      fetch: offline('fetch'),
      XMLHttpRequest: offline('XMLHttpRequest'),
      WebSocket: offline('WebSocket'),
    });
  });
  afterEach(() => void Object.assign(globalThis, real));

  it('runs every main flow with no network, and never tries to use it', async () => {
    phone = await Phone.install('offline');
    phone.at('2026-09-14', '17:00'); // a Monday

    // First launch, a plan from a template, and its 1RMs (one of them estimated).
    await phone.launch();
    await phone.tap('I understand');
    await phone.launch();
    await phone.tap('Next');
    await phone.tap('Next');
    await phone.tap('Pick a plan');
    await phone.tap(/Beginner Strength/);
    await phone.tap('Use this template');
    await phone.tap('Next');
    await phone.tap('Next');
    await phone.type('Bench press one rep max in kg', '80');
    await phone.type('Overhead press one rep max in kg', '50');
    await phone.type('Deadlift one rep max in kg', '140');
    await phone.tap('Don’t know it? Estimate it for me', 0);
    await phone.tap('Next', 0);
    await phone.type('Test set weight in kg', '100');
    await phone.tap('Next', 0);
    await phone.tap('3');
    await phone.tap('8', 0);
    await phone.tap('Next', 0);
    await phone.tap('Use this');
    await phone.tap(/^Start plan/);
    await phone.open('/history');
    expect(phone.has(/1RM estimate/)).toBe(true); // FR-3.3a step 5

    // Log a workout.
    phone.at('2026-09-14', '18:00');
    await phone.open('/');
    await phone.tap('Start workout');
    expect(phone.route).toMatch(/^\/session\//);
    await phone.asPlanned('Back squat', 180);
    await phone.asPlanned('Bench press', 180);
    await phone.tap('Finish workout');
    await phone.tap('Finish workout', 1); // some sets aren't done: "Finish anyway?"
    expect(phone.route).toMatch(/^\/session\/summary\//);

    // The rest of cycle 1, then its review.
    const planId = (await phone.repos.plans.current())!.id;
    for (const date of weeks(1, 2).slice(1)) {
      await logAndFinish(phone.live.db, planId, date, logCtx, VALUES);
    }
    phone.at('2026-09-26');
    await phone.launch();
    await phone.tap('Review');
    expect(phone.route).toMatch(/^\/review\//);
    await phone.tap(/^Increase all/);

    // Every other tab, the library, and a backup out and back in.
    for (const href of ['/week', '/plans', '/progress', '/history', '/library']) {
      await phone.open(href);
      expect(phone.has(/Couldn.t load/)).toBe(false);
    }
    await phone.open('/settings');
    await phone.tap('Export data');
    mockFiles.picks = mockFiles.shared[0]!;
    await phone.tap('Import data');
    await phone.tap('Replace my data');
    expect(phone.has('Your backup has been imported.')).toBe(true);

    expect(calls).toEqual([]);
  });
});

describe('accessibility of every screen (NFR-7, §7.17)', () => {
  it('can tell a bad control from a good one', async () => {
    const screen = await render(
      <>
        <Pressable onPress={() => {}} style={{ minHeight: 40, minWidth: 40 }}>
          <Text>✕</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Fine"
          onPress={() => {}}
          style={{ minHeight: 48 }}
        />
      </>,
    );
    expect(auditControls()).toEqual([
      'no role: "✕"',
      'no name: "✕"',
      '40 dp high: "✕"',
      '40 dp wide: "✕"',
    ]);
    await screen.unmount();
  });

  it('names every control, gives it a role, and makes it at least 48 dp', async () => {
    phone = await Phone.install('a11y');
    phone.at('2026-09-14', '17:00');
    const problems: Record<string, string[]> = {};
    const check = (name: string) => {
      const found = auditControls();
      if (found.length) problems[name] = found;
    };

    await phone.launch();
    check('disclaimer');
    await phone.tap('I understand');
    await phone.launch();
    check('onboarding 1');
    await phone.tap('Next');
    check('onboarding 2');
    await phone.tap('Next');
    check('onboarding 3');
    await phone.tap('Build a plan');
    check('builder');
    const draftId = phone.route.split('/')[2]!;
    await phone.open('/');
    check('today, no plan');
    await phone.open('/template/tpl_beginner_strength');
    check('template');
    await phone.tap('Use this template');
    check('setup 1');
    await phone.tap('Next');
    check('setup 2');
    await phone.tap('Next');
    check('setup 3');
    await phone.tap('Don’t know it? Estimate it for me', 0);
    check('estimate 1');
    await phone.tap('Next', 0);
    check('estimate 2');

    await loadSamplePlan(phone.live.db, serviceContext());
    const planId = (await phone.repos.plans.current())!.id;
    for (const date of weeks(1, 2)) {
      await logAndFinish(phone.live.db, planId, date, logCtx, VALUES);
    }
    phone.at('2026-10-15'); // missed workouts, a pending review and the backup reminder
    await phone.launch();
    check('today');
    const review = (await phone.repos.reviews.listByPlan(planId))[0]!;
    const [workout] = await phone.repos.plannedWorkouts.listByPlan(planId);
    const blueprint = await phone.repos.blueprints.workoutsOfPlan(planId);
    for (const href of [
      '/week',
      '/plans',
      '/progress',
      '/more',
      '/settings',
      '/settings/disclaimer',
      '/settings/notices',
      '/library',
      '/library/new',
      '/library/skill_back_squat',
      '/skill/skill_back_squat',
      '/history',
      `/history/${workout!.sessionId}`,
      `/session/summary/${workout!.sessionId}`,
      `/workout/${workout!.id}`,
      `/plan/${planId}`,
      `/plan/${planId}/overview`,
      `/plan/${planId}/summary`,
      `/plan/${planId}/builder`,
      `/plan/${planId}/builder/${blueprint[0]!.id}`,
      `/plan/${draftId}/builder`,
      `/review/${review.id}`,
    ]) {
      await phone.open(href);
      check(href.replace(/[0-9a-z-]*\d{5}/g, ':id'));
    }
    await phone.open('/');
    await phone.tap('Log a workout without a plan');
    check('session, empty');
    await phone.open('/week');

    expect(problems).toEqual({});
  });
});
