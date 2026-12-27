// Checkbox (DESIGN §6.5): a labelled tick box with an optional ⓘ for its term. The whole row is
// the 48 dp target, and the state is read out as well as drawn (a tick), so colour never carries it.
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { TermKey } from '../explanations';
import { useColors } from '../theme';
import { spacing, touch } from '../tokens';
import { useTypography } from '../typography';
import { Icon } from './Icon';
import { InfoTip } from './InfoTip';

export interface CheckboxProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  term?: TermKey;
  disabled?: boolean;
}

export function Checkbox({ label, checked, onChange, term, disabled = false }: CheckboxProps) {
  const c = useColors();
  const type = useTypography();
  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={label}
        accessibilityState={{ checked, disabled }}
        disabled={disabled}
        onPress={() => onChange(!checked)}
        style={[styles.toggle, styles.grow, disabled && styles.off]}
      >
        <View
          style={[
            styles.box,
            {
              backgroundColor: checked ? c.plateBlue : c.surface,
              borderColor: checked ? c.plateBlue : c.inkMuted,
            },
          ]}
        >
          {checked && <Icon name="check" color={c.onPlate} size={18} strokeWidth={3} />}
        </View>
        <Text style={[type.body, styles.grow, { color: c.ink }]}>{label}</Text>
      </Pressable>
      {term && <InfoTip term={term} />}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.cardGap,
    minHeight: touch.min,
  },
  box: {
    width: 24,
    height: 24,
    borderWidth: 2,
    borderRadius: spacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grow: { flexGrow: 1, flexShrink: 1 },
  off: { opacity: 0.5 },
});
