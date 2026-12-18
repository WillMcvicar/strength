// FullSheet: a full-screen sheet with a title, scrolling content and its buttons at the bottom,
// in the thumb zone (DESIGN §6.5). The builder's phase, deload and rule editors use it.
import type { ReactNode } from 'react';
import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useReduceMotion } from '../motion';
import { useColors } from '../theme';
import { spacing } from '../tokens';
import { useTypography } from '../typography';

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
      <View accessibilityViewIsModal style={[styles.screen, { backgroundColor: c.bg }]}>
        <ScrollView contentContainerStyle={styles.content}>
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
        <View style={[styles.bar, { borderColor: c.line, backgroundColor: c.surface }]}>
          {footer}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: spacing.screen, gap: spacing.md },
  bar: { borderTopWidth: 1, padding: spacing.md, gap: spacing.sm },
});
