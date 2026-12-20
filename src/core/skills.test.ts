import {
  canBeMainLift,
  lockedFields,
  logsLoad,
  nameKey,
  otherMuscles,
  skillChange,
  skillProblems,
  tidySkill,
  type SkillDraft,
  type SkillUsage,
} from './skills';

const draft = (over: Partial<SkillDraft> = {}): SkillDraft => ({
  name: 'Landmine press',
  muscleGroup: 'shoulders',
  secondaryMuscles: ['triceps'],
  equipment: 'barbell',
  trackingType: 'weight_reps',
  loadConvention: 'total',
  isUnilateral: false,
  isMainLift: false,
  loadIncrementKg: null,
  loadIncrementLb: null,
  ...over,
});

const NONE: SkillUsage = { logged: false, planNames: [] };
const LOGGED: SkillUsage = { logged: true, planNames: [] };
const IN_PLAN: SkillUsage = { logged: false, planNames: ['My plan'] };

describe('FR-1.3 tidySkill', () => {
  it('trims the name and collapses its spaces', () => {
    expect(tidySkill(draft({ name: '  Landmine   press ' })).name).toBe('Landmine press');
  });

  it('drops the primary muscle and repeats from the secondary muscles', () => {
    expect(
      tidySkill(draft({ secondaryMuscles: ['triceps', 'shoulders', 'chest', 'triceps'] }))
        .secondaryMuscles,
    ).toEqual(['triceps', 'chest']);
  });

  it.each(['reps_only', 'time', 'completion_only'] as const)(
    'gives a %s skill, which logs no load, the total convention (FR-1.8)',
    (trackingType) => {
      expect(tidySkill(draft({ trackingType, loadConvention: 'per_side' })).loadConvention).toBe(
        'total',
      );
    },
  );

  it('keeps a per-side convention where a load is logged', () => {
    expect(
      tidySkill(draft({ trackingType: 'bodyweight_plus_load', loadConvention: 'per_side' }))
        .loadConvention,
    ).toBe('per_side');
  });

  it.each([
    ['per side', { loadConvention: 'per_side' as const }],
    ['bodyweight', { trackingType: 'reps_only' as const }],
  ])('FR-1.9: a %s skill is never a main lift', (_, over) => {
    expect(tidySkill(draft({ ...over, isMainLift: true })).isMainLift).toBe(false);
  });

  it('FR-1.9: keeps the main-lift flag on a weight-and-reps skill loaded in total', () => {
    expect(tidySkill(draft({ isMainLift: true })).isMainLift).toBe(true);
  });
});

describe('FR-1.6 skillProblems', () => {
  it('accepts a named skill using the default increments', () => {
    expect(skillProblems(draft())).toEqual([]);
  });

  it.each([
    ['empty', '   '],
    ['over 60 characters', 'x'.repeat(61)],
  ])('rejects a name that is %s', (_, name) => {
    expect(skillProblems(draft({ name }))).toEqual(['name']);
  });

  it('accepts a 60-character name', () => {
    expect(skillProblems(draft({ name: 'x'.repeat(60) }))).toEqual([]);
  });

  it.each([
    [{ loadIncrementKg: 0.5 }, []],
    [{ loadIncrementKg: 25 }, []],
    [{ loadIncrementLb: 50 }, []],
    [{ loadIncrementKg: 0 }, ['increment']],
    [{ loadIncrementKg: -1 }, ['increment']],
    [{ loadIncrementKg: 25.5 }, ['increment']],
    [{ loadIncrementLb: 51 }, ['increment']],
    [{ loadIncrementLb: Number.NaN }, ['increment']],
    [{ loadIncrementKg: Number.POSITIVE_INFINITY }, ['increment']],
  ])('checks increments: %o → %o', (over, problems) => {
    expect(skillProblems(draft(over))).toEqual(problems);
  });

  it('lists every problem', () => {
    expect(skillProblems(draft({ name: '', loadIncrementLb: 0 }))).toEqual(['name', 'increment']);
  });
});

describe('FR-1.8 logsLoad', () => {
  it('is true only for the tracking types that log a load', () => {
    expect(logsLoad('weight_reps')).toBe(true);
    expect(logsLoad('bodyweight_plus_load')).toBe(true);
    expect(logsLoad('reps_only')).toBe(false);
    expect(logsLoad('time')).toBe(false);
    expect(logsLoad('completion_only')).toBe(false);
  });
});

describe('FR-1.9 canBeMainLift', () => {
  it('allows weight and reps loaded in total, and nothing else', () => {
    expect(canBeMainLift({ trackingType: 'weight_reps', loadConvention: 'total' })).toBe(true);
    expect(canBeMainLift({ trackingType: 'weight_reps', loadConvention: 'per_side' })).toBe(false);
    expect(canBeMainLift({ trackingType: 'bodyweight_plus_load', loadConvention: 'total' })).toBe(
      false,
    );
  });

  it('reads a loadless skill as loaded in total, whatever its stored convention', () => {
    expect(canBeMainLift({ trackingType: 'reps_only', loadConvention: 'per_side' })).toBe(false);
  });
});

describe('D-49 otherMuscles', () => {
  it('drops the primary muscle and repeats, keeping the order', () => {
    expect(otherMuscles(['abs', 'quads', 'glutes', 'abs'], 'quads')).toEqual(['abs', 'glutes']);
    expect(otherMuscles(['abs'], null)).toEqual(['abs']);
  });
});

describe('D-49 nameKey', () => {
  it('compares names without case or extra spaces', () => {
    expect(nameKey('  Back   SQUAT ')).toBe(nameKey('back squat'));
  });
});

describe('AC-60 Skill locks after logging', () => {
  it('locks tracking type and load convention once a custom skill is logged', () => {
    expect(lockedFields({ isCustom: true }, LOGGED)).toEqual({
      trackingType: 'logged',
      loadConvention: 'logged',
    });
  });

  it('D-49: locks them while a draft or running plan uses it, naming no other field', () => {
    expect(lockedFields({ isCustom: true }, IN_PLAN)).toEqual({
      trackingType: 'in_plan',
      loadConvention: 'in_plan',
    });
  });

  it('gives logging as the reason when both apply', () => {
    expect(lockedFields({ isCustom: true }, { logged: true, planNames: ['My plan'] })).toEqual({
      trackingType: 'logged',
      loadConvention: 'logged',
    });
  });

  it('leaves an unused custom skill open', () => {
    expect(lockedFields({ isCustom: true }, NONE)).toEqual({});
  });

  it('D-49: leaves only the increments open on a built-in skill', () => {
    const locked = lockedFields({ isCustom: false }, NONE);
    expect(Object.keys(locked).sort()).toEqual([
      'equipment',
      'isMainLift',
      'isUnilateral',
      'loadConvention',
      'muscleGroup',
      'name',
      'secondaryMuscles',
      'trackingType',
    ]);
    expect(new Set(Object.values(locked))).toEqual(new Set(['built_in']));
  });

  it('lets the other fields of a logged skill change', () => {
    const before = { ...draft(), isCustom: true };
    expect(
      skillChange(
        before,
        {
          name: 'Landmine press (kneeling)',
          muscleGroup: 'chest',
          secondaryMuscles: ['shoulders'],
          equipment: 'other',
          isUnilateral: true,
          isMainLift: true,
          loadIncrementKg: 1.25,
          loadIncrementLb: 2.5,
        },
        LOGGED,
      ),
    ).toEqual({
      ok: true,
      patch: {
        name: 'Landmine press (kneeling)',
        muscleGroup: 'chest',
        secondaryMuscles: ['shoulders'],
        equipment: 'other',
        isUnilateral: true,
        isMainLift: true,
        loadIncrementKg: 1.25,
        loadIncrementLb: 2.5,
      },
    });
  });

  it.each([{ trackingType: 'reps_only' as const }, { loadConvention: 'per_side' as const }])(
    'refuses a change to a locked field: %o',
    (change) => {
      expect(skillChange({ ...draft(), isCustom: true }, change, LOGGED)).toEqual({
        ok: false,
        reason: 'locked',
      });
    },
  );
});

describe('D-49 skillChange', () => {
  const custom = { ...draft(), isCustom: true };

  it('changes nothing when the values are the same', () => {
    expect(
      skillChange(custom, { name: ' Landmine press ', trackingType: 'weight_reps' }, LOGGED),
    ).toEqual({
      ok: true,
      patch: {},
    });
  });

  it('lets a built-in skill change its increments, and nothing else', () => {
    const builtIn = { ...draft({ name: 'Back squat', isMainLift: true }), isCustom: false };
    expect(skillChange(builtIn, { loadIncrementKg: 5, loadIncrementLb: null }, NONE)).toEqual({
      ok: true,
      patch: { loadIncrementKg: 5 },
    });
    expect(skillChange(builtIn, { name: 'Squat' }, NONE)).toEqual({ ok: false, reason: 'locked' });
  });

  it('carries the tidying a new tracking type needs', () => {
    const dumbbell = { ...draft({ loadConvention: 'per_side' }), isCustom: true };
    expect(skillChange(dumbbell, { trackingType: 'time' }, NONE)).toEqual({
      ok: true,
      patch: { trackingType: 'time', loadConvention: 'total' },
    });
  });

  it('clears the main-lift flag when a change makes the skill ineligible (FR-1.9)', () => {
    const main = { ...draft({ isMainLift: true }), isCustom: true };
    expect(skillChange(main, { loadConvention: 'per_side' }, NONE)).toEqual({
      ok: true,
      patch: { loadConvention: 'per_side', isMainLift: false },
    });
  });

  it.each([
    [{ name: '' }, 'bad_name'],
    [{ loadIncrementKg: 0 }, 'bad_increment'],
  ] as const)('rejects %o as %s', (change, reason) => {
    expect(skillChange(custom, change, NONE)).toEqual({ ok: false, reason });
  });
});
