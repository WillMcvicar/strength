// Sheet: the frame every bottom sheet shares (DESIGN §6.4, §7.17). It traps screen-reader focus,
// keeps its buttons clear of the home indicator, scrolls when large text makes it taller than the
// screen, and appears without sliding when the OS asks to reduce motion.
import type { ReactNode } from 'react';
import { Modal, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useReduceMotion } from '../motion';
import { useColors } from '../theme';
import { radius, spacing } from '../tokens';

export interface SheetProps {
  children: ReactNode;
  /** Android's Back, and the caller's close button. */
  onClose: () => void;
  testID?: string;
}

export function Sheet({ children, onClose, testID }: SheetProps) {
  const c = useColors();
  const reduceMotion = useReduceMotion();
  return (
    <Modal
      testID={testID}
      transparent
      animationType={reduceMotion ? 'none' : 'slide'}
      visible
      onRequestClose={onClose}
    >
      <SafeAreaView edges={['top']} style={styles.backdrop}>
        <View
          accessibilityViewIsModal
          style={[styles.sheet, { backgroundColor: c.surface, borderColor: c.line }]}
        >
          <ScrollView
            bounces={false}
            keyboardShouldPersistTaps="handled"
            automaticallyAdjustKeyboardInsets
          >
            <SafeAreaView edges={['bottom']} style={styles.content}>
              {children}
            </SafeAreaView>
          </ScrollView>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0, 0, 0, 0.5)' },
  sheet: {
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    borderWidth: 1,
    borderBottomWidth: 0,
    flexShrink: 1,
  },
  content: { padding: spacing.lg, gap: spacing.cardGap },
});
