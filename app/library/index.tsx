import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useSkillLibrary, type SkillRowView } from '@/features/skillLibrary';
import { Icon } from '@/ui/components/Icon';
import { BackHeader } from '@/ui/components/BackHeader';
import { BottomBar } from '@/ui/components/BottomBar';
import { Button } from '@/ui/components/Button';
import { Checkbox } from '@/ui/components/Checkbox';
import { NO_FILTER, SkillFilters, type SkillFilterState } from '@/ui/components/SkillFilters';
import { useColors } from '@/ui/theme';
import { radius, spacing, touch } from '@/ui/tokens';
import { useTypography } from '@/ui/typography';

// Skill Library (FR-1.3–1.5, DESIGN §7.13): search, filter by muscle (primary or secondary,
// D-49) and equipment, and show archived skills on request. A row opens the skill editor;
// "New exercise" creates a custom skill.
export default function SkillLibraryScreen() {
  const c = useColors();
  const type = useTypography();
  const [filter, setFilter] = useState<SkillFilterState>(NO_FILTER);
  const [showArchived, setShowArchived] = useState(false);
  const view = useSkillLibrary({ ...filter, showArchived });

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: c.bg }]}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <BackHeader title="Skill Library" />
        <SkillFilters value={filter} onChange={setFilter} />
        <Checkbox label="Show archived" checked={showArchived} onChange={setShowArchived} />
        {view.status === 'failed' && (
          <Text accessibilityRole="alert" style={[type.body, { color: c.ink }]}>
            Couldn’t load the exercises. Close the app and open it again.
          </Text>
        )}
        {view.status === 'ready' &&
          (view.skills.length === 0 ? (
            <Text style={[type.body, { color: c.inkMuted }]}>
              No exercises match. Try another search or filter.
            </Text>
          ) : (
            <View style={[styles.list, { backgroundColor: c.surface, borderColor: c.line }]}>
              {view.skills.map((skill) => (
                <SkillRow key={skill.id} skill={skill} />
              ))}
            </View>
          ))}
      </ScrollView>
      <BottomBar>
        <Button label="New exercise" onPress={() => router.push('/library/new')} />
      </BottomBar>
    </SafeAreaView>
  );
}

function SkillRow({ skill }: { skill: SkillRowView }) {
  const c = useColors();
  const type = useTypography();
  const tags = [skill.custom ? 'Custom' : null, skill.archived ? 'Archived' : null]
    .filter(Boolean)
    .join(' · ');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={skill.spoken}
      accessibilityHint="Opens the exercise"
      onPress={() => router.push(`/library/${skill.id}`)}
      style={({ pressed }) => [
        styles.row,
        { borderColor: c.line, backgroundColor: pressed ? c.surfaceSunk : undefined },
      ]}
    >
      <View style={styles.grow}>
        <Text style={[type.body, { color: skill.archived ? c.inkMuted : c.ink }]}>
          {skill.name}
        </Text>
        <Text style={[type.caption, { color: c.inkMuted }]}>
          {skill.detail}
          {tags ? ` · ${tags}` : ''}
        </Text>
      </View>
      <Icon name="forward" color={c.inkMuted} size={20} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: spacing.screen, gap: spacing.cardGap, paddingBottom: spacing.xl },
  list: { borderWidth: 1, borderRadius: radius.card, overflow: 'hidden' },
  row: {
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.card,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  grow: { flexGrow: 1, flexShrink: 1 },
});
