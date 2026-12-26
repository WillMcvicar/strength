// SkillPicker (DESIGN §7.1 sheets, FR-1.4, FR-1.7, FR-9.4): search the Skill Library, filter by
// muscle and equipment, and pick one exercise, to swap or add in a session or the builder.
// Archived skills are never offered (FR-1.5). A swap starts filtered to the swapped exercise's
// muscle, so its alternatives come first (D-49); "Any muscle" clears it. The exercise being
// swapped isn't offered.
import { useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { MuscleGroup } from '@/core/types';
import { useSkillSearch } from '@/features/skillSearch';

import { useColors } from '../theme';
import { spacing, touch } from '../tokens';
import { useTypography } from '../typography';
import { IconButton } from './IconButton';
import { NO_FILTER, SkillFilters, type SkillFilterState } from './SkillFilters';

export interface SkillPickerProps {
  visible: boolean;
  /** "Swap squat for…", "Add an exercise". */
  title: string;
  /** The muscle the list starts filtered to. */
  muscle?: MuscleGroup | null;
  /** A skill not to offer: the one being swapped. */
  exclude?: string;
  onPick: (skillId: string) => void;
  onClose: () => void;
}

export function SkillPicker(props: SkillPickerProps) {
  return props.visible ? <OpenPicker {...props} /> : null;
}

function OpenPicker({ title, muscle = null, exclude, onPick, onClose }: SkillPickerProps) {
  const c = useColors();
  const type = useTypography();
  const [filter, setFilter] = useState<SkillFilterState>({ ...NO_FILTER, muscle });
  const found = useSkillSearch(filter.query, filter);
  const skills = found && found.filter((s) => s.id !== exclude);
  const filtered =
    filter.query.trim() !== '' || filter.muscle !== null || filter.equipment !== null;

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView accessibilityViewIsModal style={[styles.screen, { backgroundColor: c.bg }]}>
        <View style={styles.header}>
          <Text accessibilityRole="header" style={[type.display, styles.grow, { color: c.ink }]}>
            {title}
          </Text>
          <IconButton icon="close" label="Cancel" onPress={onClose} />
        </View>
        <SkillFilters value={filter} onChange={setFilter} />
        <FlatList
          data={skills ?? []}
          keyExtractor={(s) => s.id}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            skills ? (
              <Text style={[type.body, { color: c.inkMuted }]}>
                {filtered
                  ? 'No exercises match. Try another search or filter.'
                  : 'No exercises yet.'}
              </Text>
            ) : null
          }
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={item.spoken}
              onPress={() => onPick(item.id)}
              style={[styles.row, { borderColor: c.line }]}
            >
              <Text style={[type.body, { color: c.ink }]}>{item.name}</Text>
              <Text style={[type.caption, { color: c.inkMuted }]}>{item.detail}</Text>
            </Pressable>
          )}
        />
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: spacing.screen, gap: spacing.md },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  grow: { flex: 1 },
  row: {
    minHeight: touch.min,
    justifyContent: 'center',
    borderBottomWidth: 1,
    paddingVertical: spacing.xs,
  },
});
