// SkillFilters (DESIGN §7.13, FR-1.4): the search field and the muscle and equipment chips the
// Skill Library and the Skill picker share. A muscle matches a skill's primary or secondary
// muscles (D-49). Each chip row scrolls sideways, so the list stays near the top.
import { StyleSheet, TextInput, View } from 'react-native';

import type { Equipment, MuscleGroup } from '@/core/types';
import type { SkillFilter } from '@/features/skillLibrary';
import { EQUIPMENT, EQUIPMENT_LABEL, MUSCLE_GROUPS, MUSCLE_LABEL } from '@/features/skillLabels';

import { useColors } from '../theme';
import { radius, spacing, touch } from '../tokens';
import { useTypography } from '../typography';
import { Choices } from './Choices';

export type SkillFilterState = Pick<SkillFilter, 'query' | 'muscle' | 'equipment'>;

export const NO_FILTER: SkillFilterState = { query: '', muscle: null, equipment: null };

const MUSCLES = [
  { value: '' as const, label: 'Any muscle' },
  ...MUSCLE_GROUPS.map((m) => ({ value: m, label: MUSCLE_LABEL[m] })),
];
const KINDS = [
  { value: '' as const, label: 'Any equipment' },
  ...EQUIPMENT.map((e) => ({ value: e, label: EQUIPMENT_LABEL[e] })),
];

export function SkillFilters({
  value,
  onChange,
}: {
  value: SkillFilterState;
  onChange: (value: SkillFilterState) => void;
}) {
  const c = useColors();
  const type = useTypography();
  return (
    <View style={styles.box}>
      <TextInput
        accessibilityLabel="Search exercises"
        placeholder="Search exercises"
        placeholderTextColor={c.inkMuted}
        value={value.query}
        onChangeText={(query) => onChange({ ...value, query })}
        style={[
          type.body,
          styles.search,
          { color: c.ink, backgroundColor: c.surfaceSunk, borderColor: c.line },
        ]}
      />
      <Choices<MuscleGroup | ''>
        label="Muscle"
        options={MUSCLES}
        value={value.muscle ?? ''}
        onChange={(m) => onChange({ ...value, muscle: m === '' ? null : m })}
        scroll
      />
      <Choices<Equipment | ''>
        label="Equipment"
        options={KINDS}
        value={value.equipment ?? ''}
        onChange={(e) => onChange({ ...value, equipment: e === '' ? null : e })}
        scroll
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: spacing.sm },
  search: {
    minHeight: touch.min,
    borderWidth: 1,
    borderRadius: radius.button,
    paddingHorizontal: spacing.md,
  },
});
