// ConfirmSheet (DESIGN §6.5): a confirmation that states the consequence plainly, e.g. "4 sets
// aren't done. Finish anyway?", with a button that says what happens. An `alternative` adds a
// second way on, e.g. the End plan sheet's "Review now" / "End without reviewing" (§7.9).
import { Modal, Text, View } from 'react-native';

import { useReduceMotion } from '../motion';
import { useColors } from '../theme';
import { useTypography } from '../typography';
import { Button } from './Button';
import { sheetStyles as styles } from './MenuSheet';

export interface ConfirmSheetProps {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  alternative?: { label: string; onPress: () => void; destructive?: boolean };
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmSheet({
  visible,
  title,
  message,
  confirmLabel,
  cancelLabel = 'Cancel',
  destructive = false,
  alternative,
  onConfirm,
  onCancel,
}: ConfirmSheetProps) {
  const c = useColors();
  const type = useTypography();
  const reduceMotion = useReduceMotion();
  if (!visible) return null;
  return (
    <Modal
      transparent
      animationType={reduceMotion ? 'none' : 'slide'}
      visible
      onRequestClose={onCancel}
    >
      <View style={styles.backdrop}>
        <View
          accessibilityViewIsModal
          style={[styles.sheet, { backgroundColor: c.surface, borderColor: c.line }]}
        >
          <Text accessibilityRole="header" style={[type.title, { color: c.ink }]}>
            {title}
          </Text>
          <Text style={[type.body, { color: c.ink }]}>{message}</Text>
          <Button
            label={confirmLabel}
            variant={destructive ? 'destructive' : 'primary'}
            onPress={onConfirm}
          />
          {alternative && (
            <Button
              label={alternative.label}
              variant={alternative.destructive ? 'destructive' : 'secondary'}
              onPress={alternative.onPress}
            />
          )}
          <Button label={cancelLabel} variant="secondary" onPress={onCancel} />
        </View>
      </View>
    </Modal>
  );
}
