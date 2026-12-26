// ExerciseCard (DESIGN §6.5, §7.2): an exercise in a list, "Squat  5 × 5  90 kg", with its target
// RPE on a second line (D-36). It is read as one element, e.g. "Squat, 5 sets of 5 reps, at RPE 7
// to 8, 90 kilograms". A superset shows a bracket.
import { StyleSheet, Text, View } from 'react-native';

import type { Unit } from '@/core';

import { useColors } from '../theme';
import { spacing } from '../tokens';
import { useTypography } from '../typography';
import { LoadText, spokenLoad, type LoadTextProps } from './LoadText';

export type SetTarget =
  { reps: readonly [number] | readonly [number, number] } | { seconds: number };

/** A run of identical working sets (D-45). */
export interface ExerciseGroup {
  sets: number;
  /** null for an exercise with no reps or time, e.g. completion only. */
  target: SetTarget | null;
  load?: Omit<LoadTextProps, 'unit'> | null;
  /** The target RPE, if the set has one (D-36). */
  rpe?: { min: number; max: number } | null;
  /** A top set reads "Work up to 1–3 @ RPE 8" (D-19, D-36). */
  topSet?: boolean;
  /** "60 kg ↑": the load went up since last time (double progression, FR-3.15). */
  increased?: boolean;
}

export interface ExerciseCardProps {
  name: string;
  /** One when the working sets are uniform, one per run when they differ (D-45). */
  groups: readonly ExerciseGroup[];
  unit: Unit;
  inSuperset?: boolean;
}

export function targetEffort(
  rpe: { min: number; max: number },
  target: SetTarget | null,
  topSet: boolean,
): { shown: string; spoken: string } {
  const shownRpe = rpe.min === rpe.max ? `${rpe.min}` : `${rpe.min}–${rpe.max}`;
  const spokenRpe = rpe.min === rpe.max ? `${rpe.min}` : `${rpe.min} to ${rpe.max}`;
  if (topSet && target) {
    const { shown, spoken } = prescription(target);
    return {
      shown: `Work up to ${shown} @ RPE ${shownRpe}`,
      spoken: `work up to ${spoken} at RPE ${spokenRpe}`,
    };
  }
  return { shown: `@ RPE ${shownRpe}`, spoken: `at RPE ${spokenRpe}` };
}

/** "1 rep", "5 reps": the spoken summary follows the number (§7.17). */
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function prescription(target: SetTarget): { shown: string; spoken: string } {
  if ('seconds' in target) {
    return { shown: `${target.seconds} s`, spoken: count(target.seconds, 'second', 'seconds') };
  }
  const [min, max] = target.reps;
  return max === undefined
    ? { shown: `${min}`, spoken: count(min, 'rep', 'reps') }
    : { shown: `${min}–${max}`, spoken: `${min} to ${max} reps` };
}

/** "5 × 5", or "Top 1–3" for a top set among other sets (D-45). */
function groupText(g: ExerciseGroup, labelTop: boolean): { shown: string; spoken: string } | null {
  if (!g.target) return null;
  const { shown, spoken } = prescription(g.target);
  if (labelTop && g.topSet) {
    return {
      shown: `${g.sets > 1 ? `${g.sets} × ` : ''}Top ${shown}`,
      spoken: `${g.sets > 1 ? `${g.sets} top sets` : 'top set'} of ${spoken}`,
    };
  }
  return { shown: `${g.sets} × ${shown}`, spoken: `${count(g.sets, 'set', 'sets')} of ${spoken}` };
}

/** "5 × 5 @ RPE 7–8": what a run of sets asks for, for the session screen (FR-9.2). */
export function targetText(g: ExerciseGroup): { shown: string; spoken: string } | null {
  const text = groupText(g, false);
  if (!text) return null;
  const rpe = g.rpe ? targetEffort(g.rpe, g.target, false) : null;
  return {
    shown: rpe ? `${text.shown} ${rpe.shown}` : text.shown,
    spoken: rpe ? `${text.spoken}, ${rpe.spoken}` : text.spoken,
  };
}

function spokenGroup(g: ExerciseGroup, unit: Unit, labelTop: boolean): string {
  const text = groupText(g, labelTop);
  const rpeLine = g.rpe ? targetEffort(g.rpe, g.target, g.topSet ?? false) : null;
  return [
    ...(text ? [text.spoken] : []),
    ...(rpeLine ? [rpeLine.spoken] : []),
    ...(g.load ? [spokenLoad(g.load.kg, unit, g.load.perSide, g.load.added)] : []),
    ...(g.load && g.increased ? ['up from last time'] : []),
  ].join(', ');
}

export function ExerciseCard({ name, groups, unit, inSuperset = false }: ExerciseCardProps) {
  const c = useColors();
  const type = useTypography();
  const split = groups.length > 1;
  const summary = [
    `${inSuperset ? 'Superset: ' : ''}${name}`,
    groups
      .map((g) => spokenGroup(g, unit, split))
      .filter(Boolean)
      .join('; then '),
  ]
    .filter(Boolean)
    .join(', ');

  const line = (g: ExerciseGroup) => {
    const text = groupText(g, split);
    return (
      <>
        {text && <Text style={[type.body, { color: c.inkMuted }]}>{text.shown}</Text>}
        {g.load && <LoadText {...g.load} unit={unit} />}
        {g.load && g.increased && <Text style={[type.body, { color: c.plateGreen }]}>↑</Text>}
      </>
    );
  };
  const rpeLine = (g: ExerciseGroup) => {
    const rpe = g.rpe ? targetEffort(g.rpe, g.target, g.topSet ?? false) : null;
    return (
      rpe && (
        <Text style={[type.caption, { color: g.topSet ? c.plateBlue : c.inkMuted }]}>
          {rpe.shown}
        </Text>
      )
    );
  };
  const [only] = groups;

  return (
    <View
      accessible
      accessibilityLabel={summary}
      style={[styles.card, inSuperset && [styles.superset, { borderLeftColor: c.plateBlue }]]}
    >
      <View style={styles.row}>
        <Text style={[type.body, styles.name, { color: c.ink }]}>{name}</Text>
        {!split && only && line(only)}
      </View>
      {!split && only && rpeLine(only)}
      {split &&
        groups.map((g, i) => (
          <View key={i} style={styles.group}>
            <View style={styles.row}>{line(g)}</View>
            {rpeLine(g)}
          </View>
        ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.xs / 2 },
  // Wraps rather than truncating at 200% text (§6.3).
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: spacing.sm },
  name: { flexGrow: 1, flexShrink: 1, minWidth: '40%' },
  group: { gap: spacing.xs / 2, paddingLeft: spacing.md },
  superset: { borderLeftWidth: 3, paddingLeft: spacing.sm },
});
