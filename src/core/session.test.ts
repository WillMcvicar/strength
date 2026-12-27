// DESIGN §8.2 and §7.6: pre-filling a session's sets and deciding when a set may complete
// (FR-3.12, FR-9.2, FR-9.2a, FR-9.2b, FR-9.3, FR-9.14).
import { NEW_PROGRESSION } from './doubleProgression';
import {
  completionError,
  isValidSetRpe,
  lastActivityAt,
  loadCarryTargets,
  newSet,
  nextSetId,
  restsAfter,
  prefillSets,
  rpePrompt,
  rpeRequired,
  sessionEndTime,
  valuesForTracking,
} from './session';
import type { CycleSet, SetLog } from './types';

const set = (over: Partial<CycleSet> = {}): CycleSet => ({
  id: 's',
  cycleExerciseId: 'e',
  setIndex: 1,
  isWarmup: false,
  repsMin: 5,
  repsMax: 5,
  isAmrap: false,
  targetRpeMin: 7,
  targetRpeMax: 8,
  loadType: 'percent_tm',
  loadPercent: 0.8,
  fixedLoadKg: null,
  targetTimeSec: null,
  ...over,
});

const ctx = {
  tmKg: 112.5 as number | null,
  unit: 'kg' as const,
  increment: 2.5,
  phase: { type: 'training' as const },
};

describe('prefillSets (FR-3.12, FR-9.2)', () => {
  it('snapshots the §7.6 squat: 80% of TM 112.5 kg is 90 kg × 5', () => {
    const [row] = prefillSets([set()], 'weight_reps', ctx);
    expect(row).toEqual({
      setIndex: 1,
      isWarmup: false,
      isAmrap: false,
      isTopSet: false,
      prescribedRepsMin: 5,
      prescribedRepsMax: 5,
      prescribedLoadKg: 90,
      prescribedTimeSec: null,
      targetRpeMin: 7,
      targetRpeMax: 8,
      reps: 5,
      loadKg: 90,
      timeSec: null,
    });
  });

  it('pre-fills a rep range at its bottom, and leaves AMRAP reps empty', () => {
    const [range, amrap] = prefillSets(
      [set({ repsMin: 4, repsMax: 6 }), set({ setIndex: 2, isAmrap: true, repsMax: null })],
      'weight_reps',
      ctx,
    );
    expect(range!.reps).toBe(4);
    expect(amrap!.reps).toBeNull();
    expect(amrap!.isAmrap).toBe(true);
  });

  it('leaves %-based loads empty when there is no 1RM', () => {
    const [row] = prefillSets([set()], 'weight_reps', { ...ctx, tmKg: null });
    expect(row!.loadKg).toBeNull();
    expect(row!.prescribedLoadKg).toBeNull();
  });

  it('still pre-fills fixed loads without a 1RM', () => {
    const [row] = prefillSets(
      [set({ loadType: 'fixed', loadPercent: null, fixedLoadKg: 20 })],
      'weight_reps',
      { ...ctx, tmKg: null },
    );
    expect(row!.loadKg).toBe(20);
  });

  it('uses the last logged load for double progression with no state yet (§3.12)', () => {
    const dp = set({ loadType: 'double_progression', loadPercent: null, repsMin: 8, repsMax: 12 });
    expect(prefillSets([dp], 'weight_reps', { ...ctx, lastLoadKg: 15 })[0]!.loadKg).toBe(15);
    expect(prefillSets([dp], 'weight_reps', ctx)[0]!.loadKg).toBeNull();
  });

  describe('double progression (§3.12, D-12)', () => {
    const dp = (setIndex: number) =>
      set({
        setIndex,
        loadType: 'double_progression',
        loadPercent: null,
        repsMin: 8,
        repsMax: 12,
      });
    const warmup = set({
      setIndex: 1,
      isWarmup: true,
      loadType: 'fixed',
      loadPercent: null,
      fixedLoadKg: 10,
    });
    const held = { ...NEW_PROGRESSION, workingLoadKg: 15, lastReps: [12, 11, 10] };

    it("pre-fills the working load and last session's reps, set by set, skipping warm-ups", () => {
      const rows = prefillSets([warmup, dp(2), dp(3), dp(4)], 'weight_reps', {
        ...ctx,
        dpState: held,
        lastLoadKg: 40,
      });
      expect(rows.map((r) => [r.loadKg, r.reps])).toEqual([
        [10, 5],
        [15, 12],
        [15, 11],
        [15, 10],
      ]);
    });

    it('pre-fills the bottom of the range after an increase', () => {
      const up = { ...held, workingLoadKg: 16, lastIncreaseSessionId: 's1' };
      const rows = prefillSets([dp(1), dp(2)], 'weight_reps', {
        ...ctx,
        increment: 1,
        dpState: up,
      });
      expect(rows.map((r) => [r.loadKg, r.reps])).toEqual([
        [16, 8],
        [16, 8],
      ]);
    });

    it('pre-fills the bottom of the range, and the reduced load, in a deload', () => {
      const [row] = prefillSets([dp(1)], 'weight_reps', {
        ...ctx,
        increment: 1,
        phase: { type: 'deload', loadFactor: 0.9 },
        dpState: { ...held, workingLoadKg: 16 },
      });
      // AC-53's figures: 16 × 0.9 = 14.4 → 14 kg.
      expect([row!.loadKg, row!.reps]).toEqual([14, 8]);
    });

    it('leaves AMRAP reps empty', () => {
      const amrap = { ...dp(1), isAmrap: true };
      expect(prefillSets([amrap], 'weight_reps', { ...ctx, dpState: held })[0]!.reps).toBeNull();
    });
  });

  it('applies the deload load factor', () => {
    const [row] = prefillSets([set()], 'weight_reps', {
      ...ctx,
      phase: { type: 'deload', loadFactor: 0.9 },
    });
    // 90 × 0.9 = 81 → 80 on the 2.5 kg grid
    expect(row!.loadKg).toBe(80);
  });

  it('pre-fills time targets, and nothing for completion-only items', () => {
    const plank = set({ repsMin: null, repsMax: null, loadType: 'bodyweight', targetTimeSec: 60 });
    expect(prefillSets([plank], 'time', ctx)[0]).toMatchObject({
      reps: null,
      loadKg: null,
      timeSec: 60,
      prescribedTimeSec: 60,
    });
    const run = set({ repsMin: null, repsMax: null, loadType: 'bodyweight' });
    expect(prefillSets([run], 'completion_only', ctx)[0]).toMatchObject({
      reps: null,
      loadKg: null,
      timeSec: null,
    });
  });

  it('gives no load to skills tracked without one', () => {
    expect(prefillSets([set()], 'reps_only', ctx)[0]!.loadKg).toBeNull();
  });

  it('keeps warm-ups and their order', () => {
    const rows = prefillSets(
      [
        set({ setIndex: 2 }),
        set({ setIndex: 1, isWarmup: true, loadType: 'fixed', fixedLoadKg: 60 }),
      ],
      'weight_reps',
      ctx,
    );
    expect(rows.map((r) => [r.setIndex, r.isWarmup, r.loadKg])).toEqual([
      [1, true, 60],
      [2, false, 90],
    ]);
  });
});

describe('AC-62 Top set in a session', () => {
  it('is marked as a top set and pre-filled at 97.5 kg (TM 99 × 97.5% = 96.5, rounded)', () => {
    const top = set({
      loadType: 'top_set',
      loadPercent: 0.975,
      repsMin: 1,
      repsMax: 3,
      targetRpeMin: 8,
      targetRpeMax: 8,
    });
    const [row] = prefillSets([top], 'weight_reps', { ...ctx, tmKg: 99 });
    expect(row).toMatchObject({ isTopSet: true, prescribedLoadKg: 97.5, loadKg: 97.5, reps: 1 });
  });

  it('completes only after an RPE is chosen, even on a skill that is not a main lift', () => {
    const exercise = { trackingType: 'weight_reps' as const, isMainLift: false };
    const top = { isWarmup: false, isTopSet: true };
    expect(completionError(exercise, top, { reps: 3, loadKg: 100, timeSec: null, rpe: null })).toBe(
      'rpe_required',
    );
    expect(completionError(exercise, top, { reps: 3, loadKg: 100, timeSec: null, rpe: 8 })).toBe(
      null,
    );
  });
});

describe('AC-31 Per-set RPE', () => {
  const values = { reps: 5, loadKg: 90, timeSec: null, rpe: null };
  const working = { isWarmup: false, isTopSet: false };

  it('requires an RPE on main-lift sets', () => {
    const squat = { trackingType: 'weight_reps' as const, isMainLift: true };
    expect(rpeRequired(squat, working)).toBe(true);
    expect(completionError(squat, working, values)).toBe('rpe_required');
    expect(completionError(squat, working, { ...values, rpe: 8 })).toBeNull();
  });

  it('lets accessory sets complete with the RPE left empty', () => {
    const row = { trackingType: 'weight_reps' as const, isMainLift: false };
    expect(rpeRequired(row, working)).toBe(false);
    expect(completionError(row, working, values)).toBeNull();
  });
});

describe('AC-38 Warm-ups and failed sets', () => {
  it('asks no RPE for warm-ups, even on a main lift', () => {
    const squat = { trackingType: 'weight_reps' as const, isMainLift: true };
    const warmup = { isWarmup: true, isTopSet: false };
    expect(rpeRequired(squat, warmup)).toBe(false);
    expect(
      completionError(squat, warmup, { reps: 5, loadKg: 60, timeSec: null, rpe: null }),
    ).toBeNull();
  });
});

describe('AC-37 Cardio completion', () => {
  it('completes a completion-only item with no values at all', () => {
    const run = { trackingType: 'completion_only' as const, isMainLift: false };
    expect(
      completionError(
        run,
        { isWarmup: false, isTopSet: false },
        { reps: null, loadKg: null, timeSec: null, rpe: null },
      ),
    ).toBeNull();
  });
});

describe('completionError (FR-9.3)', () => {
  const working = { isWarmup: false, isTopSet: false };
  const none = { reps: null, loadKg: null, timeSec: null, rpe: null };

  it('needs reps and a load for weight × reps sets', () => {
    const ex = { trackingType: 'weight_reps' as const, isMainLift: false };
    expect(completionError(ex, working, { ...none, loadKg: 90 })).toBe('missing_reps');
    expect(completionError(ex, working, { ...none, reps: 0, loadKg: 90 })).toBe('missing_reps');
    // §3.12: with no load to pre-fill, "done as planned" waits for one.
    expect(completionError(ex, working, { ...none, reps: 5 })).toBe('missing_load');
    expect(completionError(ex, working, { ...none, reps: 5, loadKg: 0 })).toBe('missing_load');
  });

  it('needs reps only for reps-only and weighted bodyweight skills', () => {
    for (const trackingType of ['reps_only', 'bodyweight_plus_load'] as const) {
      const ex = { trackingType, isMainLift: false };
      expect(completionError(ex, working, none)).toBe('missing_reps');
      expect(completionError(ex, working, { ...none, reps: 8 })).toBeNull();
    }
    // Assisted pull-ups log a negative added load (FR-1.2).
    const pullUp = { trackingType: 'bodyweight_plus_load' as const, isMainLift: false };
    expect(completionError(pullUp, working, { ...none, reps: 5, loadKg: -10 })).toBeNull();
  });

  it('needs a time for timed sets', () => {
    const ex = { trackingType: 'time' as const, isMainLift: false };
    expect(completionError(ex, working, none)).toBe('missing_time');
    expect(completionError(ex, working, { ...none, timeSec: 45 })).toBeNull();
  });

  it('rejects an RPE outside 6–10 in half steps', () => {
    const ex = { trackingType: 'reps_only' as const, isMainLift: false };
    expect(completionError(ex, working, { ...none, reps: 8, rpe: 8.3 })).toBe('bad_rpe');
    expect(completionError(ex, working, { ...none, reps: 8, rpe: 5.5 })).toBe('bad_rpe');
  });
});

describe('isValidSetRpe (FR-9.2a)', () => {
  it('accepts 6 to 10 in half steps', () => {
    expect([6, 6.5, 8, 9.5, 10].every(isValidSetRpe)).toBe(true);
    expect([5.5, 10.5, 7.25, Number.NaN].some(isValidSetRpe)).toBe(false);
  });
});

describe('newSet (FR-9.4, FR-9.14)', () => {
  const logged = (over: Partial<SetLog>): SetLog => ({
    id: 'x',
    sessionExerciseId: 'e',
    setIndex: 1,
    isWarmup: false,
    isAmrap: false,
    isTopSet: false,
    prescribedRepsMin: 5,
    prescribedRepsMax: 5,
    prescribedLoadKg: 90,
    prescribedTimeSec: null,
    targetRpeMin: 8,
    targetRpeMax: 8,
    reps: 5,
    loadKg: 90,
    timeSec: null,
    rpe: 8,
    status: 'completed',
    completedAt: '2026-09-14T17:30:00.000Z',
    ...over,
  });

  it('adds a working set after the last one, copying its prescription and values', () => {
    const sets = [
      logged({ id: 'w', setIndex: 1, isWarmup: true, loadKg: 60 }),
      logged({ id: 'a', setIndex: 2, reps: 4, loadKg: 92.5 }),
    ];
    expect(newSet(sets, { warmup: false })).toEqual({
      position: 2,
      prefill: {
        setIndex: 3,
        isWarmup: false,
        isAmrap: false,
        isTopSet: false,
        prescribedRepsMin: 5,
        prescribedRepsMax: 5,
        prescribedLoadKg: 90,
        prescribedTimeSec: null,
        targetRpeMin: 8,
        targetRpeMax: 8,
        reps: 4,
        loadKg: 92.5,
        timeSec: null,
      },
    });
  });

  describe('AC-74 Added warm-up', () => {
    const kg = { warmup: true, unit: 'kg', increment: 2.5 } as const;
    const values = (sets: SetLog[], options: Parameters<typeof newSet>[1] = kg) => {
      const { reps, loadKg, timeSec } = newSet(sets, options).prefill;
      return { reps, loadKg, timeSec };
    };
    const warm = (loadKg: number | null) => logged({ id: 'w', isWarmup: true, loadKg });

    it('starts at half the first working set, then goes halfway from the last warm-up', () => {
      // 90 / 2 = 45; (45 + 90) / 2 = 67.5; 97.5 / 2 = 48.75 → 47.5, ties down.
      expect(values([logged({})])).toEqual({ reps: 5, loadKg: 45, timeSec: null });
      expect(values([warm(45), logged({})]).loadKg).toBe(67.5);
      expect(values([logged({ loadKg: 97.5, reps: 1 })])).toMatchObject({ reps: 5, loadKg: 47.5 });
    });

    it('rounds in the display unit', () => {
      // 90 kg = 198.4 lb; half is 99.2 → 100 lb.
      const lb = { warmup: true, unit: 'lb', increment: 5 } as const;
      expect(values([logged({})], lb).loadKg).toBeCloseTo(100 * 0.45359237, 9);
    });

    it('is a warm-up with nothing prescribed, after the warm-ups already there', () => {
      expect(newSet([warm(45), logged({})], kg)).toMatchObject({
        position: 1,
        prefill: { setIndex: 2, isWarmup: true, prescribedLoadKg: null, targetRpeMin: null },
      });
    });

    it('never goes above the working load, nor below one increment', () => {
      expect(values([warm(95), logged({})]).loadKg).toBe(90);
      expect(values([logged({ loadKg: 2.5 })]).loadKg).toBe(2.5);
      // Assisted (negative) and bodyweight-only loads have no lighter half: the same load.
      expect(values([logged({ loadKg: -20 })]).loadKg).toBe(-20);
      expect(values([logged({ loadKg: 0 })]).loadKg).toBe(0);
    });

    it('copies the low end of the reps, or the time, when there is no load', () => {
      const none = { loadKg: null, prescribedLoadKg: null };
      expect(values([logged({ ...none, prescribedRepsMin: 8, reps: 10 })])).toEqual({
        reps: 8,
        loadKg: null,
        timeSec: null,
      });
      expect(values([logged({ ...none, prescribedRepsMin: null, reps: 10 })]).reps).toBe(10);
      expect(
        values([logged({ ...none, prescribedRepsMin: null, reps: null, timeSec: 45 })]),
      ).toEqual({ reps: null, loadKg: null, timeSec: 45 });
      expect(values([])).toEqual({ reps: null, loadKg: null, timeSec: null });
    });
  });

  it('never copies a top set: an extra set after one is a back-off set with no prescription', () => {
    const [prefill] = [
      newSet([logged({ isTopSet: true, isAmrap: true })], { warmup: false }).prefill,
    ];
    expect(prefill).toMatchObject({ isTopSet: false, isAmrap: false, prescribedLoadKg: null });
  });

  it('adds a warm-up after the existing warm-ups, with nothing prescribed', () => {
    const sets = [
      logged({ id: 'w', setIndex: 1, isWarmup: true, loadKg: 60 }),
      logged({ id: 'a', setIndex: 2 }),
      logged({ id: 'b', setIndex: 3 }),
    ];
    const { position, prefill } = newSet(sets, { warmup: true, unit: 'kg', increment: 2.5 });
    expect(position).toBe(1);
    expect(prefill).toMatchObject({
      setIndex: 2,
      isWarmup: true,
      prescribedLoadKg: null,
      prescribedRepsMin: null,
      targetRpeMin: null,
      // (60 + 90) / 2 = 75 (D-51).
      reps: 5,
      loadKg: 75,
    });
  });

  it('starts an empty exercise with one blank working set', () => {
    expect(newSet([], { warmup: false })).toEqual({
      position: 0,
      prefill: {
        setIndex: 1,
        isWarmup: false,
        isAmrap: false,
        isTopSet: false,
        prescribedRepsMin: null,
        prescribedRepsMax: null,
        prescribedLoadKg: null,
        prescribedTimeSec: null,
        targetRpeMin: null,
        targetRpeMax: null,
        reps: null,
        loadKg: null,
        timeSec: null,
      },
    });
  });
});

describe('valuesForTracking (FR-9.4 swap)', () => {
  it('keeps only the values the new tracking type records', () => {
    const v = { reps: 5, loadKg: 90, timeSec: 30 };
    expect(valuesForTracking(v, 'weight_reps')).toEqual({ reps: 5, loadKg: 90, timeSec: null });
    expect(valuesForTracking(v, 'bodyweight_plus_load')).toEqual({
      reps: 5,
      loadKg: 90,
      timeSec: null,
    });
    expect(valuesForTracking(v, 'reps_only')).toEqual({ reps: 5, loadKg: null, timeSec: null });
    expect(valuesForTracking(v, 'time')).toEqual({ reps: null, loadKg: null, timeSec: 30 });
    expect(valuesForTracking(v, 'completion_only')).toEqual({
      reps: null,
      loadKg: null,
      timeSec: null,
    });
  });
});

describe('rpePrompt (FR-9.2a, FR-9.14)', () => {
  it('requires one on main lifts and top sets, offers one on accessories, and never asks on warm-ups', () => {
    const main = { isMainLift: true };
    const accessory = { isMainLift: false };
    expect(rpePrompt(main, { isWarmup: false, isTopSet: false })).toBe('required');
    expect(rpePrompt(accessory, { isWarmup: false, isTopSet: true })).toBe('required');
    expect(rpePrompt(accessory, { isWarmup: false, isTopSet: false })).toBe('optional');
    expect(rpePrompt(main, { isWarmup: true, isTopSet: false })).toBe('none');
  });

  it('never asks on sets tracked without effort: timed and completion-only items', () => {
    const plank = { isMainLift: false, trackingType: 'time' as const };
    const run = { isMainLift: false, trackingType: 'completion_only' as const };
    expect(rpePrompt(plank, { isWarmup: false, isTopSet: false })).toBe('none');
    expect(rpePrompt(run, { isWarmup: false, isTopSet: false })).toBe('none');
  });
});

describe('superset order (§7.6)', () => {
  const ex = (id: string, group: string | null, statuses: string[]) => ({
    id,
    supersetGroup: group,
    sets: statuses.map((status, i) => ({
      id: `${id}${i + 1}`,
      status: status as 'pending',
      isWarmup: false,
    })),
  });

  it('works through plain exercises in order', () => {
    const list = [ex('a', null, ['completed', 'pending']), ex('b', null, ['pending'])];
    expect(nextSetId(list)).toBe('a2');
    expect(nextSetId([ex('a', null, ['completed'])])).toBeNull();
  });

  it('alternates between the exercises of a superset, round by round', () => {
    const list = [
      ex('a', 'g', ['completed', 'pending', 'pending']),
      ex('b', 'g', ['completed', 'pending']),
      ex('c', null, ['pending']),
    ];
    expect(nextSetId(list)).toBe('a2');
    list[0]!.sets[1]!.status = 'completed' as 'pending';
    expect(nextSetId(list)).toBe('b2');
    list[1]!.sets[1]!.status = 'completed' as 'pending';
    expect(nextSetId(list)).toBe('a3');
  });

  it('skips failed sets, which are resolved', () => {
    expect(nextSetId([ex('a', null, ['failed', 'pending'])])).toBe('a2');
  });

  it('rests only after the last exercise of a round', () => {
    const list = [
      ex('a', 'g', ['pending', 'pending', 'pending']),
      ex('b', 'g', ['pending', 'pending']),
      ex('c', null, ['pending']),
    ];
    expect(restsAfter(list, 'a1')).toBe(false);
    expect(restsAfter(list, 'b1')).toBe(true);
    // b has no third set, so a3 ends round 3.
    expect(restsAfter(list, 'a3')).toBe(true);
    expect(restsAfter(list, 'c1')).toBe(true);
    expect(restsAfter(list, 'nope')).toBe(true);
  });

  it('does a superset’s warm-ups first, so its working rounds stay paired (D-41)', () => {
    const a = ex('a', 'g', ['pending', 'pending', 'pending']);
    a.sets[0]!.isWarmup = true;
    const list = [a, ex('b', 'g', ['pending', 'pending'])];
    // A's warm-up, then A1 B1, A2 B2 — not [A warm-up, B1].
    expect(nextSetId(list)).toBe('a1');
    list[0]!.sets[0]!.status = 'completed' as 'pending';
    expect(nextSetId(list)).toBe('a2');
    expect(restsAfter(list, 'a1')).toBe(true);
    expect(restsAfter(list, 'a2')).toBe(false);
    expect(restsAfter(list, 'b1')).toBe(true);
    expect(restsAfter(list, 'a3')).toBe(false);
    expect(restsAfter(list, 'b2')).toBe(true);
  });
});

describe('D-45 load carry (§7.6)', () => {
  const pending = (id: string, setIndex: number, over: Partial<SetLog> = {}): SetLog => ({
    id,
    sessionExerciseId: 'e',
    setIndex,
    isWarmup: false,
    isAmrap: false,
    isTopSet: false,
    prescribedRepsMin: 5,
    prescribedRepsMax: 5,
    prescribedLoadKg: 61.23,
    prescribedTimeSec: null,
    targetRpeMin: 7,
    targetRpeMax: 8,
    reps: 5,
    loadKg: 61.23, // 135 lb
    timeSec: null,
    rpe: null,
    status: 'pending',
    completedAt: null,
    ...over,
  });
  const fiveByFive = [1, 2, 3, 4, 5].map((i) => pending(`s${i}`, i));

  it('a load typed on set 1 goes to the later sets still showing the same pre-fill', () => {
    expect(loadCarryTargets(fiveByFive, fiveByFive[0]!, 63.5)).toEqual(['s2', 's3', 's4', 's5']);
  });

  it('fills later empty sets, as on a first double-progression session', () => {
    const empty = [1, 2, 3].map((i) => pending(`r${i}`, i, { loadKg: null }));
    expect(loadCarryTargets(empty, empty[0]!, 31.75)).toEqual(['r2', 'r3']);
  });

  it('leaves earlier sets, done sets and sets already changed alone', () => {
    const sets = [
      pending('s1', 1),
      pending('s2', 2),
      pending('s3', 3, { status: 'completed' }),
      pending('s4', 4, { loadKg: 65 }),
      pending('s5', 5, { status: 'failed' }),
      pending('s6', 6),
    ];
    expect(loadCarryTargets(sets, sets[1]!, 63.5)).toEqual(['s6']);
  });

  it('never changes a top set or a warm-up', () => {
    const sets = [
      pending('w', 1, { isWarmup: true }),
      pending('a', 2),
      pending('t', 3, { isTopSet: true }),
      pending('b', 4),
    ];
    expect(loadCarryTargets(sets, sets[1]!, 63.5)).toEqual(['b']);
  });

  it('carries nothing from a done set, a warm-up, an unchanged load or a cleared one', () => {
    const done = [pending('a', 1, { status: 'completed' }), pending('b', 2)];
    expect(loadCarryTargets(done, done[0]!, 63.5)).toEqual([]);
    const warm = [pending('w', 1, { isWarmup: true }), pending('w2', 2, { isWarmup: true })];
    expect(loadCarryTargets(warm, warm[0]!, 20)).toEqual([]);
    expect(loadCarryTargets(fiveByFive, fiveByFive[0]!, 61.23)).toEqual([]);
    expect(loadCarryTargets(fiveByFive, fiveByFive[0]!, null)).toEqual([]);
  });

  it('follows set order, not the order the sets were given in', () => {
    const shuffled = [pending('c', 3), pending('a', 1), pending('b', 2)];
    expect(loadCarryTargets(shuffled, shuffled[1]!, 63.5)).toEqual(['b', 'c']);
  });
});

describe('D-45 stale sessions (§7.6)', () => {
  const START = '2026-09-16T20:40:00.000Z';
  const sets = [
    { completedAt: '2026-09-16T20:52:00.000Z' },
    { completedAt: null },
    { completedAt: '2026-09-16T21:10:00.000Z' },
    { completedAt: '2026-09-16T21:01:00.000Z' },
  ];

  it('takes the last completed or failed set as the last activity, else the start', () => {
    expect(lastActivityAt(START, sets)).toBe('2026-09-16T21:10:00.000Z');
    expect(lastActivityAt(START, [{ completedAt: null }])).toBe(START);
    expect(lastActivityAt(START, [])).toBe(START);
  });

  it('ends a session now when Finish comes within 2 hours of the last set', () => {
    const now = '2026-09-16T23:09:59.000Z';
    expect(sessionEndTime('2026-09-16T21:10:00.000Z', now)).toBe(now);
  });

  it('ends at the last set when Finish comes 2 hours or more later', () => {
    // Saved at 21:10, finished at 07:00 the next morning: 620 minutes would have been recorded.
    expect(sessionEndTime('2026-09-16T21:10:00.000Z', '2026-09-17T07:00:00.000Z')).toBe(
      '2026-09-16T21:10:00.000Z',
    );
    expect(sessionEndTime('2026-09-16T21:10:00.000Z', '2026-09-16T23:10:00.000Z')).toBe(
      '2026-09-16T21:10:00.000Z',
    );
  });
});
