// MenuSheet: a bottom sheet listing a few actions, for the set and exercise menus and the ✕ menu
// of the workout session (DESIGN §7.6). Each action is a full-width row that says what it does;
// destructive ones are red and need their own confirmation.
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useColors } from '../theme';
import { spacing } from '../tokens';
import { useTypography } from '../typography';
import { Button } from './Button';
import { Sheet } from './Sheet';

export interface MenuAction {
  label: string;
  onPress: () => void;
  destructive?: boolean;
}

export interface MenuSheetProps {
  visible: boolean;
  title: string;
  actions: MenuAction[];
  onClose: () => void;
  /** The close button's label, e.g. "Keep going" on the ✕ menu. */
  closeLabel?: string;
}

export function MenuSheet({
  visible,
  title,
  actions,
  onClose,
  closeLabel = 'Cancel',
}: MenuSheetProps) {
  const c = useColors();
  const type = useTypography();
  if (!visible) return null;
  return (
    <Sheet onClose={onClose}>
      <Text accessibilityRole="header" style={[type.title, { color: c.ink }]}>
        {title}
      </Text>
      <View style={styles.list}>
        {actions.map((action, i) => (
          <Pressable
            key={action.label}
            accessibilityRole="button"
            accessibilityLabel={action.label}
            onPress={() => {
              onClose();
              action.onPress();
            }}
            style={({ pressed }) => [
              styles.action,
              { borderTopColor: c.line, borderTopWidth: i === 0 ? 0 : 1 },
              pressed && { backgroundColor: c.surfaceSunk },
            ]}
          >
            <Text style={[type.body, { color: action.destructive ? c.plateRedText : c.ink }]}>
              {action.label}
            </Text>
          </Pressable>
        ))}
      </View>
      <Button label={closeLabel} variant="secondary" onPress={onClose} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  // The rows run edge to edge, so their text lines up with the title.
  list: { marginHorizontal: -spacing.lg },
  action: { minHeight: 52, paddingHorizontal: spacing.lg, justifyContent: 'center' },
});
