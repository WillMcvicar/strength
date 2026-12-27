// FullSheet: a full-screen sheet with a title, scrolling content and its buttons at the bottom,
// in the thumb zone (DESIGN §6.5). The builder's phase, deload and rule editors use it.
import type { ReactNode } from 'react';
import { Modal, ScrollView, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useReduceMotion } from '../motion';
import { useColors } from '../theme';
import { spacing } from '../tokens';
import { useTypography } from '../typography';
import { BottomBar } from './BottomBar';

export interface FullSheetProps {
  title: string;
  children: ReactNode;
  /** The sheet's buttons, primary first. */
  footer: ReactNode;
  /** Why the last save failed, in plain words. */
  error?: string | null;
  onClose: () => void;
}

export function FullSheet({ title, children, footer, error, onClose }: FullSheetProps) {
  const c = useColors();
  const type = useTypography();
  const reduceMotion = useReduceMotion();
  return (
    <Modal animationType={reduceMotion ? 'none' : 'slide'} visible onRequestClose={onClose}>
      <SafeAreaView
        edges={['top']}
        accessibilityViewIsModal
        style={[styles.screen, { backgroundColor: c.bg }]}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
        >
          <Text accessibilityRole="header" style={[type.display, { color: c.ink }]}>
            {title}
          </Text>
          {children}
          {error && (
            <Text accessibilityRole="alert" style={[type.body, { color: c.plateRedText }]}>
              {error}
            </Text>
          )}
        </ScrollView>
        <BottomBar>{footer}</BottomBar>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: spacing.screen, gap: spacing.md },
});
