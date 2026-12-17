// Move sheet (FR-4.7, D-4): one workout to another day, the rest unchanged. Never before today. A
// day that already has a workout is allowed: the sheet warns ("You'll have 2 workouts on Fri", AC-48)
// and the button becomes "Move anyway", which is the confirmation.
import { useState } from 'react';
import { Modal, Text, View } from 'react-native';

import { addDays, type LocalDate } from '@/core';

import { useReduceMotion } from '../motion';
import { useColors } from '../theme';
import { useTypography } from '../typography';
import { Button } from './Button';
import { DateStepper } from './DateStepper';
import { sheetStyles } from './MenuSheet';

export type MovePreviewProp = { ok: true; warning: string | null } | { ok: false; message: string };

export interface MoveSheetProps {
  visible: boolean;
  workoutName: string;
  /** The workout's date now. */
  from: LocalDate;
  today: LocalDate;
  preview: (to: LocalDate) => MovePreviewProp;
  busy?: boolean;
  error?: string | null;
  onMove: (to: LocalDate) => void;
  onCancel: () => void;
}

export function MoveSheet({
  visible,
  workoutName,
  from,
  today,
  preview,
  busy = false,
  error = null,
  onMove,
  onCancel,
}: MoveSheetProps) {
  const c = useColors();
  const type = useTypography();
  const reduceMotion = useReduceMotion();
  // A missed workout starts from today; one still to come from the day after its own.
  const [to, setTo] = useState(from < today ? today : addDays(from, 1));
  if (!visible) return null;

  const result = preview(to);
  const warning = result.ok ? result.warning : null;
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
            Move {workoutName}
          </Text>
          <Text style={[type.body, { color: c.inkMuted }]}>
            Only this workout moves. The rest of the plan stays where it is.
          </Text>
          <DateStepper value={to} onChange={setTo} min={today} label="New date" />
          {warning ? (
            <Text accessibilityRole="alert" style={[type.body, { color: c.ink }]}>
              {warning}
            </Text>
          ) : null}
          {!result.ok || error ? (
            <Text accessibilityRole="alert" style={[type.body, { color: c.plateRedText }]}>
              {result.ok ? error : result.message}
            </Text>
          ) : null}
          <Button
            label={warning ? 'Move anyway' : 'Move'}
            disabled={!result.ok || busy}
            onPress={() => onMove(to)}
          />
          <Button label="Cancel" variant="ghost" onPress={onCancel} />
        </View>
      </View>
    </Modal>
  );
}
