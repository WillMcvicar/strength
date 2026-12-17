import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { usePlanOneRms } from '@/features/oneRms';
import { END_MESSAGES, useEndPlan, usePlanEnding } from '@/features/programSummary';
import { useScheduleActions, useScheduleHistory } from '@/features/schedule';
import {
  usePlanOverview,
  type OverviewCellView,
  type OverviewRowView,
  type PlanOverviewView,
} from '@/features/week';
import { BackHeader } from '@/ui/components/BackHeader';
import { Button } from '@/ui/components/Button';
import { ConfirmSheet } from '@/ui/components/ConfirmSheet';
import { OneRmSection } from '@/ui/components/OneRmSection';
import { phaseFills, PlanRibbon } from '@/ui/components/PlanRibbon';
import { ProgressMeter } from '@/ui/components/ProgressMeter';
import { ScheduleHistory } from '@/ui/components/ScheduleHistory';
import { STATUS_LOOK, statusBorder } from '@/ui/components/StatusChip';
import { spokenDay } from '@/ui/format';
import { useColors } from '@/ui/theme';
import { radius, spacing, touch } from '@/ui/tokens';
import { useTypography } from '@/ui/typography';

// The plan overview grid (FR-8.4, DESIGN §7.3): a row per plan week with its phase colour on the
// left edge, deload and taper weeks labelled, and a cell per workout showing its status. A cell
// opens Workout detail. The full progress meter sits on top (FR-8.3); underneath, until Plan
// Detail (§7.9) arrives in Slice 12: the 1RMs with their cycle lock (AC-17), the schedule
// history with Undo (FR-4.13), and End plan (FR-4.15).
export default function PlanOverviewScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const view = usePlanOverview(id);
  const c = useColors();
  const type = useTypography();

  if (view.status === 'loading') return null;
  const overview = view.status === 'ready' ? view.overview : null;
  if (!overview) {
    return (
      <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: c.bg }]}>
        <View style={styles.content}>
          <BackHeader title="Whole plan" />
          <Text accessibilityRole="alert" style={[type.body, { color: c.ink }]}>
            {view.status === 'failed'
              ? 'Couldn’t load this plan. Close the app and open it again.'
              : 'This plan no longer exists.'}
          </Text>
        </View>
      </SafeAreaView>
    );
  }
  return <Overview planId={id} overview={overview} />;
}

function Overview({ planId, overview }: { planId: string; overview: PlanOverviewView }) {
  const c = useColors();
  const fills = phaseFills(overview.ribbon);
  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: c.bg }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <BackHeader title={overview.name} />
        <PlanRibbon phases={overview.ribbon} currentWeek={overview.progress.currentWeek} />
        <ProgressMeter progress={overview.progress} variant="full" />
        <View style={[styles.grid, { backgroundColor: c.surface, borderColor: c.line }]}>
          {overview.rows.map((row, i) => {
            const fill = fills[row.phaseIndex];
            return (
              <WeekRow
                key={row.weekIndex}
                row={row}
                current={row.weekIndex === overview.progress.currentWeek}
                edge={fill ? { backgroundColor: c[fill.color], opacity: fill.opacity } : {}}
                first={i === 0}
              />
            );
          })}
        </View>
        <OneRms planId={planId} />
        <History planId={planId} />
        <EndPlan planId={planId} />
      </ScrollView>
    </SafeAreaView>
  );
}

function History({ planId }: { planId: string }) {
  const history = useScheduleHistory(planId);
  const { undo, busy } = useScheduleActions();
  const [error, setError] = useState<string | null>(null);
  if (history.status !== 'ready') return null;
  return (
    <ScheduleHistory
      rows={history.rows}
      busy={busy}
      error={error}
      onUndo={(changeId) => {
        setError(null);
        void undo(changeId).then((outcome) => setError(outcome.ok ? null : outcome.message));
      }}
    />
  );
}

function OneRms({ planId }: { planId: string }) {
  const view = usePlanOneRms(planId);
  if (view.status !== 'ready' || !view.oneRms || view.oneRms.skills.length === 0) return null;
  return <OneRmSection oneRms={view.oneRms} />;
}

/**
 * FR-4.15, §7.9: End plan, confirmed. A pending review is offered first ("Review now" completes
 * the reviews in order, then ends the plan); afterwards the Program Summary opens.
 */
function EndPlan({ planId }: { planId: string }) {
  const c = useColors();
  const type = useTypography();
  const view = usePlanEnding(planId);
  const { end, busy } = useEndPlan();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (view.status !== 'ready' || !view.plan?.running) return null;
  const { name, pendingReviewId, sessionInProgress } = view.plan;

  const endNow = async () => {
    setConfirming(false);
    const outcome = await end(planId);
    if (outcome.ok) router.replace(`/plan/${planId}/summary`);
    else setError(outcome.message);
  };
  return (
    <View style={styles.danger}>
      {error && (
        <Text accessibilityRole="alert" style={[type.body, { color: c.plateRedText }]}>
          {error}
        </Text>
      )}
      <Button
        label="End plan"
        variant="destructive"
        disabled={busy}
        onPress={() => {
          // Checked first, so "Review now" can't finish the reviews and then fail to end it.
          setError(sessionInProgress ? END_MESSAGES.session_in_progress : null);
          setConfirming(!sessionInProgress);
        }}
      />
      <ConfirmSheet
        visible={confirming}
        title={`End ${name}?`}
        message="Workouts from today on will be marked as not done. Your history and PRs are kept."
        confirmLabel={pendingReviewId ? 'Review now' : 'End plan'}
        destructive={pendingReviewId === null}
        alternative={
          pendingReviewId
            ? { label: 'End without reviewing', destructive: true, onPress: () => void endNow() }
            : undefined
        }
        onConfirm={() => {
          if (!pendingReviewId) return void endNow();
          setConfirming(false);
          router.push(`/review/${pendingReviewId}?ending=1`);
        }}
        onCancel={() => setConfirming(false)}
      />
    </View>
  );
}

function WeekRow({
  row,
  current,
  edge,
  first,
}: {
  row: OverviewRowView;
  current: boolean;
  edge: { backgroundColor?: string; opacity?: number };
  first: boolean;
}) {
  const c = useColors();
  const type = useTypography();
  const heading = `Week ${row.weekIndex}${row.label ? ` · ${row.label}` : ''}`;
  return (
    <View
      testID="overview-row"
      style={[styles.row, !first && { borderTopWidth: 1, borderTopColor: c.line }]}
    >
      <View style={[styles.edge, edge]} />
      <View style={styles.rowBody}>
        <Text
          accessibilityRole="header"
          accessibilityLabel={current ? `${heading}, this week` : heading}
          style={[type.label, { color: current ? c.plateBlue : c.ink }]}
        >
          {heading}
          {current ? ' · now' : ''}
        </Text>
        <View style={styles.cells}>
          {row.cells.map((cell) => (
            <Cell key={cell.workoutId} cell={cell} />
          ))}
        </View>
      </View>
    </View>
  );
}

function Cell({ cell }: { cell: OverviewCellView }) {
  const c = useColors();
  const type = useTypography();
  const look = STATUS_LOOK[cell.status];
  const tone = { color: c[look.color] };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${cell.name}, ${spokenDay(cell.date)}, ${look.label}`}
      accessibilityHint="Opens the workout"
      onPress={() => router.push(`/workout/${cell.workoutId}`)}
      style={[styles.cell, { borderColor: statusBorder(cell.status, c) }]}
    >
      <Text style={[type.title, tone]}>{look.icon}</Text>
      <Text numberOfLines={2} style={[type.caption, styles.cellName, { color: c.ink }]}>
        {cell.name}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  danger: { gap: spacing.sm, marginTop: spacing.lg },
  screen: { flex: 1 },
  content: { padding: spacing.screen, gap: spacing.cardGap },
  grid: { borderWidth: 1, borderRadius: radius.card, overflow: 'hidden' },
  row: { flexDirection: 'row' },
  edge: { width: 6 },
  rowBody: { flex: 1, padding: spacing.sm, gap: spacing.xs },
  cells: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  cell: {
    minWidth: touch.min * 1.5,
    minHeight: touch.min,
    flexBasis: 0,
    flexGrow: 1,
    maxWidth: 160,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: radius.button,
    padding: spacing.xs,
  },
  cellName: { textAlign: 'center' },
});
