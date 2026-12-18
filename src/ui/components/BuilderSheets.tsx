// The Plan builder's sheets (DESIGN §7.10; FR-2.4, FR-2.5, FR-2.11, FR-2.12, FR-3.5, C-8, D-23,
// D-48): a training phase's settings, a suggested-increase rule, a deload's settings, and where a
// new deload goes. Each save waits for the service, and a refusal stays on the sheet.
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { cycleNote, toDisplay, toKg, type RuleInput, type Unit } from '@/core';
import type { IncreaseType, ReviewMode } from '@/core/types';

import { useColors } from '../theme';
import { radius, spacing, touch } from '../tokens';
import { useTypography } from '../typography';
import { Button } from './Button';
import { Choices } from './Choices';
import { FullSheet } from './FullSheet';
import { InfoTip } from './InfoTip';
import { Stepper } from './Stepper';

const trim = (n: number) => Number(n.toFixed(2));
const percent = (fraction: number) => `${trim(fraction * 100)}%`;
/** Steps a fraction without float drift: 0.025 + 0.005 = 0.03. */
const stepped = (value: number, delta: number) => Math.round((value + delta) * 1000) / 1000;

function useSave(onClose: () => void) {
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const run = async (task: () => Promise<string | null>) => {
    setSaving(true);
    const reason = await task();
    setSaving(false);
    if (reason) setError(reason);
    else onClose();
  };
  return { error, saving, run };
}

// ───────────── Phase ─────────────

export interface PhasePatch {
  name?: string;
  trainingWeeks?: number;
  cycleLengthWeeks?: number;
  reviewMode?: Extract<ReviewMode, 'every_cycle' | 'none'>;
}

export interface PhaseSheetProps {
  phase: {
    name: string;
    trainingWeeks: number;
    cycleLengthWeeks: number;
    reviewMode: ReviewMode;
    ruleText: string;
  };
  /** Length, cycle and review mode change only in a draft (FR-2.9). */
  draft: boolean;
  rulesOpen: boolean;
  onSave: (patch: PhasePatch) => Promise<string | null>;
  /** Closes this sheet and opens the rule's. */
  onEditRule: () => void;
  onClose: () => void;
}

export function PhaseSheet({
  phase,
  draft,
  rulesOpen,
  onSave,
  onEditRule,
  onClose,
}: PhaseSheetProps) {
  const c = useColors();
  const type = useTypography();
  const { error, saving, run } = useSave(onClose);
  const [name, setName] = useState(phase.name);
  const [weeks, setWeeks] = useState(phase.trainingWeeks);
  const [cycle, setCycle] = useState(phase.cycleLengthWeeks);
  const [review, setReview] = useState<'every_cycle' | 'none'>(
    phase.reviewMode === 'none' ? 'none' : 'every_cycle',
  );
  const note = cycleNote(weeks, cycle);
  const patch: PhasePatch = {
    ...(name.trim() !== phase.name ? { name } : {}),
    ...(weeks !== phase.trainingWeeks ? { trainingWeeks: weeks } : {}),
    ...(cycle !== phase.cycleLengthWeeks ? { cycleLengthWeeks: cycle } : {}),
    ...(review !== phase.reviewMode ? { reviewMode: review } : {}),
  };
  const letters = 'ABCDEFGH';
  return (
    <FullSheet
      title={`Edit ${phase.name}`}
      error={error}
      onClose={onClose}
      footer={
        <>
          <Button
            label="Save"
            disabled={saving || name.trim() === '' || Object.keys(patch).length === 0}
            onPress={() => void run(() => onSave(patch))}
          />
          <Button label="Cancel" variant="ghost" onPress={onClose} />
        </>
      }
    >
      <Text style={[type.label, { color: c.inkMuted }]}>Name</Text>
      <TextInput
        accessibilityLabel="Phase name"
        value={name}
        onChangeText={setName}
        style={[
          type.body,
          styles.input,
          { color: c.ink, backgroundColor: c.surfaceSunk, borderColor: c.line },
        ]}
      />
      <Stepper
        label="Training weeks"
        value={String(weeks)}
        disabled={!draft}
        canDecrease={weeks > 1}
        canIncrease={weeks < 52}
        onDecrease={() => setWeeks(weeks - 1)}
        onIncrease={() => setWeeks(weeks + 1)}
      />
      <View style={styles.row}>
        <View style={styles.grow}>
          <Stepper
            label="Cycle length, weeks"
            value={String(cycle)}
            disabled={!draft}
            canDecrease={cycle > 1}
            canIncrease={cycle < 8}
            onDecrease={() => setCycle(cycle - 1)}
            onIncrease={() => setCycle(cycle + 1)}
          />
        </View>
        <InfoTip term="cycle" />
      </View>
      <Text accessibilityLiveRegion="polite" style={[type.body, { color: c.ink }]}>
        {note.text}
        {note.partial ? '. The last cycle is cut short.' : ''}
      </Text>
      {cycle < phase.cycleLengthWeeks && (
        <Text style={[type.body, { color: c.plateRedText }]}>
          {cycle + 1 === phase.cycleLengthWeeks
            ? `Week ${letters[cycle]}’s days will be removed.`
            : `The days in weeks ${letters[cycle]}–${letters[phase.cycleLengthWeeks - 1]} will be removed.`}
        </Text>
      )}
      <Text style={[type.label, { color: c.inkMuted }]}>Cycle Review</Text>
      <Choices
        label="Cycle Review"
        disabled={!draft}
        options={[
          { value: 'every_cycle', label: 'Every cycle' },
          { value: 'none', label: 'No review' },
        ]}
        value={review}
        onChange={setReview}
      />
      {!draft && (
        <Text style={[type.body, { color: c.inkMuted }]}>
          Once a plan has started, its length, cycles and reviews stay as they are.
        </Text>
      )}
      <Text style={[type.label, { color: c.inkMuted }]}>Suggested increase</Text>
      <Text style={[type.body, { color: c.ink }]}>{phase.ruleText}</Text>
      <Button
        label="Change suggested increase"
        variant="secondary"
        disabled={!rulesOpen}
        onPress={onEditRule}
      />
    </FullSheet>
  );
}

// ───────────── Increase rule ─────────────

export interface RuleSheetProps {
  /** "Suggested increase", "Back squat’s increase". */
  title: string;
  /** Null when a lift follows its phase. */
  rule: RuleInput | null;
  /** A lift's rule can follow its phase's ("Same as phase"). */
  allowSame?: boolean;
  unit: Unit;
  /** The weight increment in the display unit: a fixed step's ± and minimum. */
  increment: number;
  onSave: (rule: RuleInput | null) => Promise<string | null>;
  onClose: () => void;
}

type RuleKind = IncreaseType | 'same';
const BLANK = {
  value: null,
  valueLb: null,
  fallbackType: null,
  fallbackValue: null,
  fallbackValueLb: null,
};

/** A fixed step in the display unit; one given in the other unit only applies in both (C-8). */
function fixedIn(kg: number | null, lb: number | null, unit: Unit, increment: number): number {
  const own = unit === 'kg' ? kg : lb;
  if (own !== null) return own;
  const other = unit === 'kg' ? lb : kg;
  return other === null
    ? increment
    : trim(toDisplay(toKg(other, unit === 'kg' ? 'lb' : 'kg'), unit));
}

export function RuleSheet({
  title,
  rule,
  allowSame = false,
  unit,
  increment,
  onSave,
  onClose,
}: RuleSheetProps) {
  const c = useColors();
  const type = useTypography();
  const { error, saving, run } = useSave(onClose);
  const [kind, setKind] = useState<RuleKind>(rule?.type ?? (allowSame ? 'same' : 'estimated'));
  const [pct, setPct] = useState(rule?.type === 'percent' ? (rule.value ?? 0.025) : 0.025);
  const [fixed, setFixed] = useState(
    rule?.type === 'fixed' ? fixedIn(rule.value, rule.valueLb, unit, increment) : increment,
  );
  const [fallback, setFallback] = useState<'percent' | 'fixed' | 'none'>(
    rule?.type === 'estimated' ? (rule.fallbackType ?? 'none') : 'percent',
  );
  const [fallbackPct, setFallbackPct] = useState(
    rule?.type === 'estimated' && rule.fallbackType === 'percent'
      ? (rule.fallbackValue ?? 0.025)
      : 0.025,
  );
  const [fallbackFixed, setFallbackFixed] = useState(
    rule?.type === 'estimated' && rule.fallbackType === 'fixed'
      ? fixedIn(rule.fallbackValue, rule.fallbackValueLb, unit, increment)
      : increment,
  );
  const inUnit = (v: number) =>
    unit === 'kg' ? { value: v, valueLb: null } : { value: null, valueLb: v };

  const built = (): RuleInput | null => {
    switch (kind) {
      case 'same':
        return null;
      case 'none':
        return { type: 'none', ...BLANK };
      case 'percent':
        return { type: 'percent', ...BLANK, value: pct };
      case 'fixed':
        return { type: 'fixed', ...BLANK, ...inUnit(fixed) };
      case 'estimated': {
        if (fallback === 'none') return { type: 'estimated', ...BLANK, fallbackType: 'none' };
        const step =
          fallback === 'percent' ? { value: fallbackPct, valueLb: null } : inUnit(fallbackFixed);
        return {
          type: 'estimated',
          ...BLANK,
          fallbackType: fallback,
          fallbackValue: step.value,
          fallbackValueLb: step.valueLb,
        };
      }
    }
  };

  const percentStepper = (label: string, value: number, set: (n: number) => void) => (
    <Stepper
      label={label}
      value={percent(value)}
      canDecrease={value > 0.005}
      canIncrease={value < 0.2}
      onDecrease={() => set(stepped(value, -0.005))}
      onIncrease={() => set(stepped(value, 0.005))}
    />
  );
  const fixedStepper = (label: string, value: number, set: (n: number) => void) => (
    <Stepper
      label={label}
      value={`${trim(value)} ${unit}`}
      canDecrease={value > increment}
      onDecrease={() => set(trim(value - increment))}
      onIncrease={() => set(trim(value + increment))}
    />
  );

  return (
    <FullSheet
      title={title}
      error={error}
      onClose={onClose}
      footer={
        <>
          <Button label="Save" disabled={saving} onPress={() => void run(() => onSave(built()))} />
          <Button label="Cancel" variant="ghost" onPress={onClose} />
        </>
      }
    >
      <Text style={[type.body, { color: c.inkMuted }]}>
        What each Cycle Review suggests for the 1RM. You confirm every change yourself.
      </Text>
      <Choices<RuleKind>
        label="Suggested increase"
        options={[
          ...(allowSame ? [{ value: 'same' as const, label: 'Same as phase' }] : []),
          { value: 'estimated', label: 'Estimated' },
          { value: 'percent', label: 'Percentage' },
          { value: 'fixed', label: 'Fixed' },
          { value: 'none', label: 'None' },
        ]}
        value={kind}
        onChange={setKind}
      />
      {kind === 'percent' && percentStepper('Each cycle', pct, setPct)}
      {kind === 'fixed' && fixedStepper('Each cycle', fixed, setFixed)}
      {kind === 'estimated' && (
        <>
          <View style={styles.row}>
            <Text style={[type.body, styles.grow, { color: c.ink }]}>
              From the best top set or AMRAP set of the cycle. Without one, it uses:
            </Text>
            <InfoTip term="e1rm" />
          </View>
          <Choices
            label="Without a top set"
            options={[
              { value: 'percent', label: 'Percentage' },
              { value: 'fixed', label: 'Fixed' },
              { value: 'none', label: 'No increase' },
            ]}
            value={fallback}
            onChange={setFallback}
          />
          {fallback === 'percent' &&
            percentStepper('Fallback each cycle', fallbackPct, setFallbackPct)}
          {fallback === 'fixed' &&
            fixedStepper('Fallback each cycle', fallbackFixed, setFallbackFixed)}
        </>
      )}
    </FullSheet>
  );
}

// ───────────── Deload ─────────────

export interface DeloadPatch {
  lengthWeeks?: number;
  volumeFactor?: number;
  loadFactor?: number;
  rpeCap?: number;
}

export interface DeloadSheetProps {
  deload: {
    name: string;
    weeks: string;
    lengthWeeks: number;
    volumeFactor: number;
    loadFactor: number;
    rpeCap: number | null;
    workouts: { id: string; name: string; exercises: string }[];
  };
  /** A deload changes only in a draft (D-23). */
  draft: boolean;
  onSave: (patch: DeloadPatch) => Promise<string | null>;
  onRemove: () => void;
  onOpenWorkout: (workoutId: string) => void;
  onClose: () => void;
}

export function DeloadSheet({
  deload,
  draft,
  onSave,
  onRemove,
  onOpenWorkout,
  onClose,
}: DeloadSheetProps) {
  const c = useColors();
  const type = useTypography();
  const { error, saving, run } = useSave(onClose);
  const [length, setLength] = useState(deload.lengthWeeks);
  const [volume, setVolume] = useState(deload.volumeFactor);
  const [load, setLoad] = useState(deload.loadFactor);
  const [rpe, setRpe] = useState(deload.rpeCap ?? 7);
  const patch: DeloadPatch = {
    ...(length !== deload.lengthWeeks ? { lengthWeeks: length } : {}),
    ...(volume !== deload.volumeFactor ? { volumeFactor: volume } : {}),
    ...(load !== deload.loadFactor ? { loadFactor: load } : {}),
    ...(rpe !== deload.rpeCap ? { rpeCap: rpe } : {}),
  };
  // D-48: volume and the RPE cap shape the deload's workouts, so changing them rebuilds them.
  const rebuild = patch.volumeFactor !== undefined || patch.rpeCap !== undefined;
  return (
    <FullSheet
      title={`Deload · ${deload.weeks}`}
      error={error}
      onClose={onClose}
      footer={
        <>
          {draft && (
            <Button
              label={rebuild ? 'Save and rebuild workouts' : 'Save'}
              disabled={saving || Object.keys(patch).length === 0}
              onPress={() => void run(() => onSave(patch))}
            />
          )}
          {draft && (
            <Button
              label="Remove deload"
              variant="destructive"
              disabled={saving}
              onPress={() => {
                onClose();
                onRemove();
              }}
            />
          )}
          <Button label={draft ? 'Cancel' : 'Close'} variant="ghost" onPress={onClose} />
        </>
      }
    >
      <View style={styles.row}>
        <Text style={[type.body, styles.grow, { color: c.inkMuted }]}>
          A lighter week to recover: fewer sets, lighter loads and easier efforts. It doesn’t count
          towards a cycle and has no review.
        </Text>
        <InfoTip term="deload" />
      </View>
      <Stepper
        label="Length, weeks"
        value={String(length)}
        disabled={!draft}
        canDecrease={length > 1}
        canIncrease={length < 2}
        onDecrease={() => setLength(1)}
        onIncrease={() => setLength(2)}
      />
      <Stepper
        label="Sets, % of usual"
        value={percent(volume)}
        disabled={!draft}
        canDecrease={volume > 0.2}
        canIncrease={volume < 1}
        onDecrease={() => setVolume(stepped(volume, -0.05))}
        onIncrease={() => setVolume(stepped(volume, 0.05))}
      />
      <Stepper
        label="Load, % of usual"
        value={percent(load)}
        disabled={!draft}
        canDecrease={load > 0.5}
        canIncrease={load < 1}
        onDecrease={() => setLoad(stepped(load, -0.025))}
        onIncrease={() => setLoad(stepped(load, 0.025))}
      />
      <Stepper
        label="RPE cap"
        value={String(rpe)}
        disabled={!draft}
        canDecrease={rpe > 6}
        canIncrease={rpe < 10}
        onDecrease={() => setRpe(rpe - 0.5)}
        onIncrease={() => setRpe(rpe + 0.5)}
      />
      {rebuild && (
        <Text accessibilityLiveRegion="polite" style={[type.body, { color: c.ink }]}>
          This replaces any changes you made to the deload’s workouts.
        </Text>
      )}
      {!draft && (
        <Text style={[type.body, { color: c.inkMuted }]}>
          Once a plan has started, its deloads stay as they are.
        </Text>
      )}
      <Text style={[type.label, { color: c.inkMuted }]}>Workouts</Text>
      {deload.workouts.map((w) => (
        <Pressable
          key={w.id}
          accessibilityRole="button"
          accessibilityLabel={`${w.name}, ${w.exercises}`}
          accessibilityHint="Opens the workout"
          onPress={() => {
            onClose();
            onOpenWorkout(w.id);
          }}
          style={[styles.item, { borderColor: c.line, backgroundColor: c.surface }]}
        >
          <Text style={[type.body, styles.grow, { color: c.ink }]}>{w.name}</Text>
          <Text style={[type.label, { color: c.inkMuted }]}>{w.exercises} ›</Text>
        </Pressable>
      ))}
    </FullSheet>
  );
}

// ───────────── Adding a deload ─────────────

export interface AddDeloadSheetProps {
  totalWeeks: number;
  onAdd: (afterWeek: number, lengthWeeks: number) => Promise<string | null>;
  onClose: () => void;
}

export function AddDeloadSheet({ totalWeeks, onAdd, onClose }: AddDeloadSheetProps) {
  const c = useColors();
  const type = useTypography();
  const { error, saving, run } = useSave(onClose);
  const [where, setWhere] = useState<'end' | 'inside'>('end');
  const [after, setAfter] = useState(Math.min(6, Math.max(1, totalWeeks - 1)));
  const [length, setLength] = useState(1);
  const afterWeek = where === 'end' ? totalWeeks : after;
  const first = afterWeek + 1;
  const weeks = length === 1 ? `week ${first}` : `weeks ${first}–${first + 1}`;
  return (
    <FullSheet
      title="Add a deload"
      error={error}
      onClose={onClose}
      footer={
        <>
          <Button
            label="Insert deload"
            disabled={saving}
            onPress={() => void run(() => onAdd(afterWeek, length))}
          />
          <Button label="Cancel" variant="ghost" onPress={onClose} />
        </>
      }
    >
      <Choices
        label="Where"
        options={[
          { value: 'end', label: 'At the end' },
          ...(totalWeeks > 1 ? [{ value: 'inside' as const, label: 'After a week' }] : []),
        ]}
        value={where}
        onChange={setWhere}
      />
      {where === 'inside' && (
        <Stepper
          label="After week"
          value={String(after)}
          canDecrease={after > 1}
          canIncrease={after < totalWeeks - 1}
          onDecrease={() => setAfter(after - 1)}
          onIncrease={() => setAfter(after + 1)}
        />
      )}
      <Stepper
        label="Length, weeks"
        value={String(length)}
        canDecrease={length > 1}
        canIncrease={length < 2}
        onDecrease={() => setLength(1)}
        onIncrease={() => setLength(2)}
      />
      <Text accessibilityLiveRegion="polite" style={[type.body, { color: c.ink }]}>
        The deload will be {weeks}, and the plan {totalWeeks + length} weeks long.
        {where === 'inside' ? ' The weeks after it carry on the same cycles.' : ''}
      </Text>
    </FullSheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  grow: { flexGrow: 1, flexShrink: 1 },
  input: {
    minHeight: touch.min,
    borderWidth: 1,
    borderRadius: radius.button,
    paddingHorizontal: spacing.md,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: touch.min,
    borderWidth: 1,
    borderRadius: radius.card,
    paddingHorizontal: spacing.md,
  },
});
