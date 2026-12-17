// "1RM & training max" (DESIGN §7.9 section 3, FR-3.4, AC-17): the current cycle's values per
// skill, read-only, with a note saying when and where they can change.
import { StyleSheet, Text, View } from 'react-native';

import { formatLoad } from '@/core';
import type { PlanOneRmsView } from '@/features/oneRms';

import { useColors } from '../theme';
import { radius, spacing } from '../tokens';
import { useTypography } from '../typography';
import { InfoTip } from './InfoTip';

export function OneRmSection({ oneRms }: { oneRms: PlanOneRmsView }) {
  const c = useColors();
  const type = useTypography();
  const { unit } = oneRms;
  return (
    <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.line }]}>
      <View style={styles.heading}>
        <Text accessibilityRole="header" style={[type.title, styles.grow, { color: c.ink }]}>
          1RM & training max
        </Text>
        <InfoTip term="tm" />
      </View>
      {oneRms.skills.map((s) => (
        <View
          key={s.skillId}
          accessible
          accessibilityLabel={`${s.name}: 1RM ${formatLoad(s.oneRmKg, unit)}, training max ${formatLoad(s.tmKg, unit)}`}
          style={styles.row}
        >
          <Text style={[type.body, styles.grow, { color: c.ink }]}>{s.name}</Text>
          <Text style={[type.label, { color: c.ink }]}>1RM {formatLoad(s.oneRmKg, unit)}</Text>
          <Text style={[type.body, { color: c.inkMuted }]}>TM {formatLoad(s.tmKg, unit)}</Text>
        </View>
      ))}
      <Text style={[type.caption, { color: c.inkMuted }]}>
        {oneRms.lock === 'this_cycle' ? '🔒 ' : ''}
        {oneRms.note}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.card, padding: spacing.card, gap: spacing.sm },
  heading: { flexDirection: 'row', alignItems: 'center' },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: spacing.sm },
  grow: { flexGrow: 1, flexShrink: 1 },
});
