// BackHeader (DESIGN §7.1, §7.17): a pushed screen's title beside a labelled Back control, since
// the stack hides the native header. The control is 48 dp and says where it goes; `action` holds a
// quiet control for the screen as a whole.
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useColors } from '../theme';
import { spacing } from '../tokens';
import { useTypography } from '../typography';
import { IconButton } from './IconButton';

export interface BackHeaderProps {
  title: string;
  backLabel?: string;
  action?: ReactNode;
  /** Overrides leaving the screen, e.g. for a flow's previous step. */
  onBack?: () => void;
}

export function BackHeader({ title, backLabel = 'Back', action, onBack }: BackHeaderProps) {
  const c = useColors();
  const type = useTypography();
  return (
    <View style={styles.header}>
      <IconButton
        icon="back"
        size={28}
        label={backLabel}
        onPress={onBack ?? (() => router.back())}
      />
      <Text accessibilityRole="header" style={[type.display, styles.title, { color: c.ink }]}>
        {title}
      </Text>
      {action}
    </View>
  );
}

const styles = StyleSheet.create({
  // The chevron, not its target, lines up with the cards below.
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: -spacing.cardGap,
    marginTop: -spacing.sm,
  },
  title: { flex: 1 },
});
