// The sheets behind a workout's schedule actions (FR-4.5, FR-4.7, FR-4.12; DESIGN §7.2, §7.3):
// Push back / Pull forward, Move this one only, and Skip, for any planned workout. Today and
// Workout detail open them with a request; they close themselves once the change is made.
import { useState } from 'react';

import {
  previewMove,
  previewShift,
  useScheduleActions,
  useScheduleScope,
} from '@/features/schedule';

import { ConfirmSheet } from './ConfirmSheet';
import { MoveSheet } from './MoveSheet';
import { ShiftSheet, type ShiftDirection } from './ShiftSheet';

export type ScheduleRequest =
  | { kind: 'shift'; workoutId: string; direction: ShiftDirection }
  | { kind: 'move' | 'skip'; workoutId: string }
  | null;

export interface ScheduleSheetsProps {
  request: ScheduleRequest;
  onClose: () => void;
}

export function ScheduleSheets({ request, onClose }: ScheduleSheetsProps) {
  const view = useScheduleScope(request?.workoutId ?? null);
  const actions = useScheduleActions();
  const [error, setError] = useState<string | null>(null);
  const scope = view.status === 'ready' ? view.scope : null;
  if (!request || !scope) return null;

  const close = () => {
    setError(null);
    onClose();
  };
  const finish = (result: { ok: true } | { ok: false; message: string }) => {
    if (result.ok) close();
    else setError(result.message);
  };

  if (request.kind === 'shift') {
    return (
      <ShiftSheet
        visible
        workoutName={scope.name}
        initialDirection={request.direction}
        preview={(offset) => previewShift(scope, offset)}
        busy={actions.busy}
        error={error}
        onApply={(offset) => void actions.shift(scope.workoutId, offset).then(finish)}
        onCancel={close}
      />
    );
  }
  if (request.kind === 'move') {
    return (
      <MoveSheet
        visible
        workoutName={scope.name}
        from={scope.date}
        today={scope.today}
        preview={(to) => previewMove(scope, to)}
        busy={actions.busy}
        error={error}
        onMove={(to) => void actions.move(scope.workoutId, to).then(finish)}
        onCancel={close}
      />
    );
  }
  return (
    <ConfirmSheet
      visible
      title={`Skip ${scope.name}?`}
      message={error ?? 'It won’t count as missed, and the rest of the plan stays where it is.'}
      confirmLabel="Skip workout"
      onConfirm={() => void actions.skip(scope.workoutId).then(finish)}
      onCancel={close}
    />
  );
}
