import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useTemplate, type TemplateCycleWeekView, type TemplatePhaseView } from '@/features/plans';
import { useCreatePlanFromTemplate } from '@/features/planSetup';
import { BackHeader } from '@/ui/components/BackHeader';
import { BottomBar } from '@/ui/components/BottomBar';
import { Button } from '@/ui/components/Button';
import { Choices } from '@/ui/components/Choices';
import { ExerciseCard } from '@/ui/components/ExerciseCard';
import { PlanRibbon } from '@/ui/components/PlanRibbon';
import { useColors } from '@/ui/theme';
import { radius, spacing, touch } from '@/ui/tokens';
import { useTypography } from '@/ui/typography';

// Template detail (FR-2.2, DESIGN §7.4): description, ribbon, phases, sessions per week and a
// preview of each cycle week. "Use this template" opens Plan setup (§7.5), built next.
export default function TemplateScreen() {
  const c = useColors();
  const type = useTypography();
  const { id } = useLocalSearchParams<{ id: string }>();
  const view = useTemplate(id);
  const { create, busy } = useCreatePlanFromTemplate();
  const [week, setWeek] = useState(0);

  // §8.1: the draft gives Plan setup a plan id to write to.
  const use = async (templateId: string) => {
    const planId = await create(templateId);
    if (planId !== null) router.push(`/plan/${planId}/setup`);
  };

  if (view.status === 'loading') return null;
  if (view.status === 'failed' || view.template === null) {
    return (
      <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: c.bg }]}>
        <Text accessibilityRole="alert" style={[type.body, styles.padded, { color: c.ink }]}>
          {view.status === 'failed'
            ? 'Couldn’t load this template. Close the app and open it again.'
            : 'This template isn’t available.'}
        </Text>
      </SafeAreaView>
    );
  }

  const t = view.template;
  const shown = t.cycleWeeks[Math.min(week, t.cycleWeeks.length - 1)];
  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: c.bg }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <BackHeader title={t.name} />
        <Text style={[type.body, { color: c.inkMuted }]}>{t.description}</Text>
        <Text style={[type.label, { color: c.ink }]}>{t.summary}</Text>
        <PlanRibbon phases={t.ribbon} currentWeek={null} />

        <View style={styles.section}>
          <Text accessibilityRole="header" style={[type.label, { color: c.inkMuted }]}>
            Phases
          </Text>
          <View style={[styles.phases, { backgroundColor: c.surface, borderColor: c.line }]}>
            {t.phases.map((phase, i) => (
              <PhaseRow key={`${phase.name}-${i}`} phase={phase} first={i === 0} />
            ))}
          </View>
        </View>

        {shown && (
          <View style={styles.section}>
            <Text accessibilityRole="header" style={[type.label, { color: c.inkMuted }]}>
              What a cycle looks like
            </Text>
            {t.cycleWeeks.length > 1 && (
              <Choices
                label="Cycle week"
                options={t.cycleWeeks.map((w, i) => ({ value: i, label: w.label }))}
                value={week}
                onChange={setWeek}
              />
            )}
            <CycleWeek week={shown} unit={t.unit} />
          </View>
        )}
      </ScrollView>
      <BottomBar>
        <Button label="Use this template" disabled={busy} onPress={() => void use(t.id)} />
      </BottomBar>
    </SafeAreaView>
  );
}

function PhaseRow({ phase, first }: { phase: TemplatePhaseView; first: boolean }) {
  const c = useColors();
  const type = useTypography();
  return (
    <View style={[styles.phase, { borderTopColor: c.line, borderTopWidth: first ? 0 : 1 }]}>
      <Text style={[type.body, styles.grow, { color: c.ink }]}>{phase.name}</Text>
      <View style={styles.facts}>
        <Text style={[type.label, { color: c.inkMuted }]}>{phase.length}</Text>
        <Text style={[type.label, { color: c.inkMuted }]}>{phase.increase}</Text>
      </View>
    </View>
  );
}

function CycleWeek({ week, unit }: { week: TemplateCycleWeekView; unit: 'kg' | 'lb' }) {
  const c = useColors();
  const type = useTypography();
  return (
    <View style={styles.section}>
      {week.workouts.map((workout) => (
        <View
          key={workout.id}
          style={[styles.card, { backgroundColor: c.surface, borderColor: c.line }]}
        >
          <Text accessibilityRole="header" style={[type.title, { color: c.ink }]}>
            {workout.name}
          </Text>
          <Text style={[type.label, { color: c.inkMuted }]}>{workout.day}</Text>
          {workout.rows.map((row) => (
            <ExerciseCard
              key={row.exerciseId}
              name={row.name}
              groups={row.groups}
              unit={unit}
              inSuperset={row.inSuperset}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  padded: { padding: spacing.screen },
  content: { padding: spacing.screen, gap: spacing.cardGap },
  section: { gap: spacing.sm },
  phases: { borderWidth: 1, borderRadius: radius.card, paddingHorizontal: spacing.card },
  phase: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: touch.min,
    paddingVertical: spacing.cardGap,
  },
  grow: { flexGrow: 1, flexShrink: 1 },
  facts: { alignItems: 'flex-end' },
  card: { borderWidth: 1, borderRadius: radius.card, padding: spacing.card, gap: spacing.sm },
});
