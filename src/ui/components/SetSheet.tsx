// SetSheet (DESIGN §7.10 set prescription editor; FR-2.4, FR-1.9, D-19): one set, or the straight
// sets together with their count. Only the load types the skill allows are offered; a top set
// keeps to 1–5 reps with a required RPE, and a warm-up has no RPE or AMRAP. Saving waits for the
// service: a refusal stays on the sheet in plain words.
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  loadTypesFor,
  toDisplay,
  toKg,
  withLoadType,
  type SetInput,
  type SkillShape,
  type Unit,
} from '@/core';
import type { LoadType } from '@/core/types';

import { useColors } from '../theme';
import { spacing, touch } from '../tokens';
import { useTypography } from '../typography';
import { Button } from './Button';
import { Choices } from './Choices';
import { FullSheet } from './FullSheet';
import { InfoTip } from './InfoTip';
import { NumberField } from './NumberField';
import { Stepper } from './Stepper';

export const LOAD_TYPE_LABEL: Record<LoadType, string> = {
  percent_tm: '% of TM',
  top_set: 'Top set',
  double_progression: 'Double progression',
  fixed: 'Fixed',
  bodyweight: 'Bodyweight',
};

export interface SetSheetProps {
  visible: boolean;
  /** "Back squat · set 2", "Back squat · all sets". */
  title: string;
  set: SetInput;
  /** Editing the straight sets together: how many there are (1–20). */
  count?: number;
  skill: SkillShape;
  unit: Unit;
  /** The skill's increment in the display unit. */
  increment: number;
  /** Resolves to null once saved, or to the reason it wasn't. */
  onSave: (set: SetInput, count: number | undefined) => Promise<string | null>;
  onRemove?: () => void;
  onClose: () => void;
}

export function SetSheet(props: SetSheetProps) {
  return props.visible ? <OpenSheet {...props} /> : null;
}

const REPS = new Set(['weight_reps', 'reps_only', 'bodyweight_plus_load']);
const trim = (n: number) => Number(n.toFixed(2));
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const span = (min: number | null, max: number | null) =>
  min === max || min === null ? `${max}` : `${min}–${max}`;

function OpenSheet({
  title,
  set: initial,
  count: initialCount,
  skill,
  unit,
  increment,
  onSave,
  onRemove,
  onClose,
}: SetSheetProps) {
  const c = useColors();
  const type = useTypography();
  const [set, setSet] = useState<SetInput>(initial);
  const [count, setCount] = useState(initialCount);
  const shownLoad =
    initial.fixedLoadKg === null ? '' : String(trim(toDisplay(initial.fixedLoadKg, unit)));
  const [load, setLoad] = useState(shownLoad);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const patch = (p: Partial<SetInput>) => setSet((s) => ({ ...s, ...p }));

  const loadTypes = loadTypesFor(skill);
  const top = set.loadType === 'top_set';
  const maxReps = top ? 5 : 100;
  const reps = REPS.has(skill.trackingType);
  const typed = load.trim() === '' ? null : Number(load);
  const loadOk = set.loadType !== 'fixed' || (typed !== null && Number.isFinite(typed));
  const loadLabel =
    skill.trackingType === 'bodyweight_plus_load' ? 'Added load (minus for assisted)' : 'Load';

  const save = async () => {
    // An untouched load keeps the stored kg: the trimmed display converted back would drift.
    const fixedLoadKg =
      set.loadType !== 'fixed' || typed === null
        ? null
        : load === shownLoad && initial.fixedLoadKg !== null
          ? initial.fixedLoadKg
          : toKg(typed, unit);
    setSaving(true);
    const reason = await onSave({ ...set, fixedLoadKg }, count);
    setSaving(false);
    if (reason) setError(reason);
    else onClose();
  };

  return (
    <FullSheet
      title={title}
      error={error}
      onClose={onClose}
      footer={
        <>
          <Button label="Save" disabled={saving || !loadOk} onPress={() => void save()} />
          {onRemove && (
            <Button
              label="Remove set"
              variant="destructive"
              disabled={saving}
              onPress={() => {
                onClose();
                onRemove();
              }}
            />
          )}
          <Button label="Cancel" variant="ghost" onPress={onClose} />
        </>
      }
    >
      {count !== undefined && (
        <Stepper
          label="Sets"
          value={String(count)}
          canDecrease={count > 1}
          canIncrease={count < 20}
          onDecrease={() => setCount(count - 1)}
          onIncrease={() => setCount(count + 1)}
        />
      )}
      {loadTypes.length > 1 && !set.isWarmup && (
        <View style={styles.field}>
          <Text style={[type.label, { color: c.inkMuted }]}>Load type</Text>
          <Choices
            label="Load type"
            options={loadTypes
              .filter((t) => count === undefined || t !== 'top_set')
              .map((t) => ({ value: t, label: LOAD_TYPE_LABEL[t] }))}
            value={set.loadType}
            onChange={(t) => {
              const next = withLoadType(set, t);
              setSet(next);
              if (t === 'fixed' && next.fixedLoadKg !== null && load === '') {
                setLoad(String(trim(toDisplay(next.fixedLoadKg, unit))));
              }
            }}
          />
        </View>
      )}

      {reps && set.repsMin !== null && set.repsMax !== null && (
        <>
          <Stepper
            label={set.repsMin === set.repsMax ? 'Reps' : 'Reps from'}
            value={String(set.repsMin)}
            canDecrease={set.repsMin > 1}
            canIncrease={set.repsMin < maxReps}
            onDecrease={() => patch({ repsMin: set.repsMin! - 1 })}
            onIncrease={() =>
              patch({
                repsMin: set.repsMin! + 1,
                repsMax: Math.max(set.repsMax!, set.repsMin! + 1),
              })
            }
          />
          <Stepper
            label="Reps up to"
            value={String(set.repsMax)}
            canDecrease={set.repsMax > 1}
            canIncrease={set.repsMax < maxReps}
            onDecrease={() =>
              patch({
                repsMax: set.repsMax! - 1,
                repsMin: Math.min(set.repsMin!, set.repsMax! - 1),
              })
            }
            onIncrease={() => patch({ repsMax: set.repsMax! + 1 })}
          />
          {!top && !set.isWarmup && (
            <Toggle
              label="AMRAP: as many reps as possible"
              checked={set.isAmrap}
              onChange={(isAmrap) => patch({ isAmrap })}
              term="amrap"
            />
          )}
        </>
      )}
      {set.targetTimeSec !== null && (
        <Stepper
          label="Time"
          value={`${set.targetTimeSec} s`}
          canDecrease={set.targetTimeSec > 5}
          onDecrease={() => patch({ targetTimeSec: set.targetTimeSec! - 5 })}
          onIncrease={() => patch({ targetTimeSec: set.targetTimeSec! + 5 })}
        />
      )}

      {(set.loadType === 'percent_tm' || top) && set.loadPercent !== null && (
        <Stepper
          label={top ? 'Starting load, % of TM' : 'Load, % of TM'}
          value={`${trim(set.loadPercent * 100)}%`}
          canDecrease={set.loadPercent > 0.05}
          canIncrease={set.loadPercent < 1.2}
          onDecrease={() =>
            patch({
              loadPercent: trim(clamp(set.loadPercent! - 0.025, 0.025, 1.2) * 1000) / 1000,
            })
          }
          onIncrease={() =>
            patch({
              loadPercent: trim(clamp(set.loadPercent! + 0.025, 0.025, 1.2) * 1000) / 1000,
            })
          }
        />
      )}
      {set.loadType === 'fixed' && (
        <View style={styles.field}>
          <Text style={[type.label, { color: c.inkMuted }]}>{loadLabel}</Text>
          <NumberField
            label={loadLabel}
            suffix={unit}
            value={load}
            onChange={setLoad}
            placeholder={`e.g. ${trim(increment * 8)}`}
          />
        </View>
      )}
      {set.loadType === 'double_progression' && (
        <View style={styles.note}>
          <Text style={[type.body, styles.grow, { color: c.inkMuted }]}>
            Starts from the load you log first, and goes up by {trim(increment)} {unit} once every
            set reaches the top of the rep range.
          </Text>
          <InfoTip term="double_progression" />
        </View>
      )}

      {!set.isWarmup && (
        <>
          {!top && (
            <Toggle
              label="Target RPE"
              checked={set.targetRpeMax !== null}
              onChange={(on) =>
                patch(
                  on
                    ? { targetRpeMin: 7, targetRpeMax: 8 }
                    : { targetRpeMin: null, targetRpeMax: null },
                )
              }
              term="rpe"
            />
          )}
          {set.targetRpeMax !== null && (
            <>
              <Stepper
                label="RPE from"
                value={String(set.targetRpeMin ?? set.targetRpeMax)}
                canDecrease={(set.targetRpeMin ?? set.targetRpeMax) > 6}
                canIncrease={(set.targetRpeMin ?? set.targetRpeMax) < 10}
                onDecrease={() =>
                  patch({ targetRpeMin: (set.targetRpeMin ?? set.targetRpeMax!) - 0.5 })
                }
                onIncrease={() => {
                  const min = (set.targetRpeMin ?? set.targetRpeMax!) + 0.5;
                  patch({ targetRpeMin: min, targetRpeMax: Math.max(min, set.targetRpeMax!) });
                }}
              />
              <Stepper
                label="RPE up to"
                value={String(set.targetRpeMax)}
                canDecrease={set.targetRpeMax > 6}
                canIncrease={set.targetRpeMax < 10}
                onDecrease={() => {
                  const max = set.targetRpeMax! - 0.5;
                  patch({
                    targetRpeMax: max,
                    targetRpeMin: Math.min(set.targetRpeMin ?? max, max),
                  });
                }}
                onIncrease={() => patch({ targetRpeMax: set.targetRpeMax! + 0.5 })}
              />
            </>
          )}
        </>
      )}
      <Text accessibilityLiveRegion="polite" style={[type.label, { color: c.inkMuted }]}>
        {count !== undefined ? `${count} × ` : ''}
        {set.repsMax !== null
          ? `${span(set.repsMin, set.repsMax)}${set.isAmrap ? '+' : ''} reps`
          : ''}
        {set.targetRpeMax !== null ? ` @ RPE ${span(set.targetRpeMin, set.targetRpeMax)}` : ''}
      </Text>
    </FullSheet>
  );
}

function Toggle({
  label,
  checked,
  onChange,
  term,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  term?: 'amrap' | 'rpe';
}) {
  const c = useColors();
  const type = useTypography();
  return (
    <View style={styles.note}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={label}
        accessibilityState={{ checked }}
        onPress={() => onChange(!checked)}
        style={[styles.toggle, styles.grow]}
      >
        <Text style={[type.title, { color: checked ? c.plateBlue : c.inkMuted }]}>
          {checked ? '☑' : '☐'}
        </Text>
        <Text style={[type.body, styles.grow, { color: c.ink }]}>{label}</Text>
      </Pressable>
      {term && <InfoTip term={term} />}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: spacing.xs },
  note: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: touch.min },
  grow: { flexGrow: 1, flexShrink: 1 },
});
