// Program Summary (FR-3.9, FR-4.15, DESIGN §7.8, §7.9): after the Final Review, or after ending a
// plan early. Adherence, sessions, the PRs set during the plan and each skill's 1RM start → end,
// with "Start a new plan" (Plan setup pre-fills these 1RMs, FR-3.3) and Done.
import { router, useLocalSearchParams } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { formatLoad, type Unit } from '@/core';
import { useProgramSummary, type ProgramOneRmView } from '@/features/programSummary';
import { BottomBar } from '@/ui/components/BottomBar';
import { Button } from '@/ui/components/Button';
import { PrList } from '@/ui/components/PrList';
import { useColors } from '@/ui/theme';
import { radius, spacing } from '@/ui/tokens';
import { useTypography } from '@/ui/typography';

const toToday = () => router.dismissTo('/');

export default function ProgramSummaryScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const view = useProgramSummary(id);
  const c = useColors();
  const type = useTypography();

  if (view.status === 'loading') return null;
  const summary = view.status === 'ready' ? view.summary : null;
  if (!summary) {
    return (
      <SafeAreaView style={[styles.screen, { backgroundColor: c.bg }]}>
        <View style={styles.content}>
          <Text accessibilityRole="alert" style={[type.body, { color: c.ink }]}>
            {view.status === 'failed'
              ? 'Couldn’t load this summary. Close the app and open it again.'
              : 'This plan hasn’t finished yet.'}
          </Text>
          <Button label="Back to Today" onPress={toToday} />
        </View>
      </SafeAreaView>
    );
  }

  const adherence =
    summary.adherence === null ? null : `Adherence ${Math.round(summary.adherence * 100)}%`;
  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: c.bg }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={[type.display, { color: c.ink }]}>
          {summary.title}
        </Text>
        <Text style={[type.title, { color: c.ink }]}>{summary.name}</Text>
        <Text style={[type.body, { color: c.ink }]}>
          {adherence ? `${summary.sessions} · ${adherence}` : summary.sessions}
        </Text>
        <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.line }]}>
          <Text accessibilityRole="header" style={[type.title, { color: c.ink }]}>
            1RM changes
          </Text>
          {summary.oneRms.length === 0 ? (
            <Text style={[type.body, { color: c.inkMuted }]}>No 1RMs in this plan.</Text>
          ) : (
            summary.oneRms.map((row) => (
              <OneRmRow key={row.skillId} row={row} unit={summary.unit} />
            ))
          )}
        </View>
        {summary.prs.length > 0 ? (
          <PrList prs={{ prs: summary.prs, firstLog: [] }} unit={summary.unit} />
        ) : (
          <Text style={[type.body, { color: c.inkMuted }]}>No new PRs in this plan.</Text>
        )}
      </ScrollView>
      <BottomBar>
        <Button label="Start a new plan" onPress={() => router.dismissTo('/plans')} />
        <Button label="Done" variant="ghost" onPress={toToday} />
      </BottomBar>
    </SafeAreaView>
  );
}

function OneRmRow({ row, unit }: { row: ProgramOneRmView; unit: Unit }) {
  const c = useColors();
  const type = useTypography();
  const show = (kg: number | null) => (kg === null ? '—' : formatLoad(kg, unit));
  const text = `${show(row.startKg)} → ${show(row.endKg)}`;
  return (
    <View
      accessible
      accessibilityLabel={`${row.name}, ${show(row.startKg)} to ${show(row.endKg)}`}
      style={styles.row}
    >
      <Text style={[type.body, styles.name, { color: c.ink }]}>{row.name}</Text>
      <Text style={[type.label, { color: c.ink }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: spacing.screen, gap: spacing.cardGap },
  card: { borderWidth: 1, borderRadius: radius.card, padding: spacing.card, gap: spacing.sm },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, alignItems: 'baseline' },
  name: { flexGrow: 1, flexShrink: 1 },
});
