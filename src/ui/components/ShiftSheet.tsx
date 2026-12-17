// Shift sheet (DESIGN §7.9, FR-4.5): Push back / Pull forward, a day stepper (1–14) and a live
// preview: "Wed 16 → Fri 18, Fri 18 → Sun 20, and 11 more. Plan now ends Sun 18 Oct." A rejected
// shift's reason replaces the preview and disables Apply (FR-4.6).
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import type { DateChange, LocalDate } from '@/core';

import { formatDay, formatDayOfMonth, spokenDay } from '../format';
import { useReduceMotion } from '../motion';
import { useColors } from '../theme';
import { radius, spacing, touch } from '../tokens';
import { useTypography } from '../typography';
import { Button } from './Button';
import { sheetStyles } from './MenuSheet';

export type ShiftDirection = 'back' | 'forward';

export type ShiftPreviewProp =
  { ok: true; changes: DateChange[]; endDate: LocalDate } | { ok: false; message: string };

export interface ShiftSheetProps {
  visible: boolean;
  workoutName: string;
  initialDirection?: ShiftDirection;
  /** What a shift of `offsetDays` would do; negative pulls forward. */
  preview: (offsetDays: number) => ShiftPreviewProp;
  busy?: boolean;
  /** Why the last Apply failed. */
  error?: string | null;
  onApply: (offsetDays: number) => void;
  onCancel: () => void;
}

const MAX_DAYS = 14;

/** "Wed 16 → Fri 18, Fri 18 → Sun 20, and 11 more. Plan now ends Sun 18 Oct." */
export function previewText(changes: readonly DateChange[], endDate: LocalDate) {
  const shown = changes.slice(0, 2);
  const more = changes.length - shown.length;
  const list = (day: (d: LocalDate) => string, arrow: string) =>
    shown.map((c) => `${day(c.from)}${arrow}${day(c.to)}`).join(', ') +
    (more > 0 ? `, and ${more} more` : '');
  return {
    shown: `${list(formatDayOfMonth, ' → ')}. Plan now ends ${formatDay(endDate)}.`,
    spoken: `${list(spokenDay, ' moves to ')}. Plan now ends ${spokenDay(endDate)}.`,
  };
}

export function ShiftSheet({
  visible,
  workoutName,
  initialDirection = 'back',
  preview,
  busy = false,
  error = null,
  onApply,
  onCancel,
}: ShiftSheetProps) {
  const c = useColors();
  const type = useTypography();
  const reduceMotion = useReduceMotion();
  const [direction, setDirection] = useState<ShiftDirection>(initialDirection);
  const [days, setDays] = useState(1);
  if (!visible) return null;

  const offset = direction === 'back' ? days : -days;
  const result = preview(offset);
  const text = result.ok ? previewText(result.changes, result.endDate) : null;

  const choice = (value: ShiftDirection, label: string) => {
    const selected = direction === value;
    return (
      <Pressable
        accessibilityRole="radio"
        accessibilityState={{ selected, checked: selected }}
        accessibilityLabel={label}
        onPress={() => setDirection(value)}
        style={[
          styles.choice,
          {
            backgroundColor: selected ? c.plateBlue : c.surface,
            borderColor: selected ? c.plateBlue : c.line,
          },
        ]}
      >
        <Text style={[type.label, { color: selected ? c.onPlate : c.ink }]}>{label}</Text>
      </Pressable>
    );
  };

  const step = (delta: number, label: string) => {
    const next = days + delta;
    const disabled = next < 1 || next > MAX_DAYS;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => setDays(next)}
        style={[
          styles.step,
          { borderColor: c.line, backgroundColor: c.surface, opacity: disabled ? 0.4 : 1 },
        ]}
      >
        <Text style={[type.label, { color: c.ink }]}>{delta < 0 ? '−' : '+'}</Text>
      </Pressable>
    );
  };

  return (
    <Modal
      transparent
      animationType={reduceMotion ? 'none' : 'slide'}
      visible
      onRequestClose={onCancel}
    >
      <View style={sheetStyles.backdrop}>
        <View
          accessibilityViewIsModal
          style={[sheetStyles.sheet, { backgroundColor: c.surface, borderColor: c.line }]}
        >
          <Text accessibilityRole="header" style={[type.title, { color: c.ink }]}>
            Shift the plan
          </Text>
          <Text style={[type.body, { color: c.inkMuted }]}>
            {workoutName} and every workout after it move together, keeping their spacing.
          </Text>
          <View accessibilityRole="radiogroup" accessibilityLabel="Direction" style={styles.row}>
            {choice('back', 'Push back')}
            {choice('forward', 'Pull forward')}
          </View>
          <View style={styles.row}>
            {step(-1, 'One day fewer')}
            <Text
              accessibilityLiveRegion="polite"
              style={[type.title, styles.days, { color: c.ink }]}
            >
              {days} {days === 1 ? 'day' : 'days'}
            </Text>
            {step(1, 'One day more')}
          </View>
          {text ? (
            <Text
              accessibilityLiveRegion="polite"
              accessibilityLabel={text.spoken}
              style={[type.body, { color: c.ink }]}
            >
              {text.shown}
            </Text>
          ) : null}
          {!result.ok || error ? (
            <Text accessibilityRole="alert" style={[type.body, { color: c.plateRedText }]}>
              {result.ok ? error : result.message}
            </Text>
          ) : null}
          <Button
            label={`${direction === 'back' ? 'Push back' : 'Pull forward'} ${days} ${days === 1 ? 'day' : 'days'}`}
            disabled={!result.ok || busy}
            onPress={() => onApply(offset)}
          />
          <Button label="Cancel" variant="ghost" onPress={onCancel} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  choice: {
    flex: 1,
    borderWidth: 1,
    borderRadius: radius.button,
    minHeight: touch.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
  step: {
    borderWidth: 1,
    borderRadius: radius.button,
    minHeight: touch.min,
    minWidth: touch.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
  days: { flex: 1, textAlign: 'center' },
});
