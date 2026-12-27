// "1RM & training max" (DESIGN §7.9 section 3, FR-3.3b, FR-3.4, AC-17): the current cycle's values
// per skill, with a note saying when and where they can change. Before the plan's first workout,
// and for a lift added later with no 1RM yet, a row opens the editor (D-48).
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { formatLoad } from '@/core';
import type { PlanOneRmsView, PlanOneRmView } from '@/features/oneRms';

import { useColors } from '../theme';
import { radius, spacing, touch } from '../tokens';
import { useTypography } from '../typography';
import { Icon } from './Icon';
import { InfoTip } from './InfoTip';

export interface OneRmSectionProps {
  oneRms: PlanOneRmsView;
  /** Opens the editor for an editable lift; without it, every row is read-only. */
  onEdit?: (skill: PlanOneRmView) => void;
}

export function OneRmSection({ oneRms, onEdit }: OneRmSectionProps) {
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
      {oneRms.skills.map((s) => {
        const oneRm = s.oneRmKg === null ? 'Not set' : formatLoad(s.oneRmKg, unit);
        const tm = s.tmKg === null ? null : formatLoad(s.tmKg, unit);
        const spoken = `${s.name}: 1RM ${oneRm}${tm ? `, training max ${tm}` : ''}`;
        const verb = s.oneRmKg === null ? 'Set' : 'Change';
        const content = (
          <>
            <Text style={[type.body, styles.grow, { color: c.ink }]}>{s.name}</Text>
            <Text style={[type.label, { color: c.ink }]}>1RM {oneRm}</Text>
            {tm && <Text style={[type.body, { color: c.inkMuted }]}>TM {tm}</Text>}
            {s.editable && onEdit && (
              <Text style={[type.label, { color: c.plateBlue }]}>{verb}</Text>
            )}
          </>
        );
        return s.editable && onEdit ? (
          <Pressable
            key={s.skillId}
            accessibilityRole="button"
            accessibilityLabel={`${spoken}. ${verb} 1RM`}
            onPress={() => onEdit(s)}
            style={[styles.row, styles.target]}
          >
            {content}
          </Pressable>
        ) : (
          <View key={s.skillId} accessible accessibilityLabel={spoken} style={styles.row}>
            {content}
          </View>
        );
      })}
      <View style={styles.note}>
        {oneRms.lock === 'this_cycle' && <Icon name="lock" color={c.inkMuted} size={16} />}
        <Text style={[type.caption, styles.noteText, { color: c.inkMuted }]}>{oneRms.note}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  note: { flexDirection: 'row', gap: spacing.sm },
  noteText: { flex: 1 },
  card: { borderWidth: 1, borderRadius: radius.card, padding: spacing.card, gap: spacing.sm },
  heading: { flexDirection: 'row', alignItems: 'center' },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: spacing.sm },
  target: { minHeight: touch.min, alignItems: 'center' },
  grow: { flexGrow: 1, flexShrink: 1 },
});
