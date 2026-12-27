import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { toDisplay, toKg } from '@/core';
import { useUpdatePlanSkill } from '@/features/builderActions';
import { usePlanOneRms, type PlanOneRmView } from '@/features/oneRms';
import { usePlanDetail, type PlanDetailView } from '@/features/planDetail';
import { END_MESSAGES, useEndPlan, usePlanEnding } from '@/features/programSummary';
import { useScheduleActions, useScheduleHistory } from '@/features/schedule';
import { Icon } from '@/ui/components/Icon';
import { BackHeader } from '@/ui/components/BackHeader';
import { Button } from '@/ui/components/Button';
import { ConfirmSheet } from '@/ui/components/ConfirmSheet';
import { DeletePlanButton } from '@/ui/components/DeletePlanButton';
import { NumberSheet } from '@/ui/components/NumberSheet';
import { OneRmSection } from '@/ui/components/OneRmSection';
import { PlanRibbon } from '@/ui/components/PlanRibbon';
import { ProgressMeter } from '@/ui/components/ProgressMeter';
import { ScheduleHistory } from '@/ui/components/ScheduleHistory';
import { ScheduleSheets, type ScheduleRequest } from '@/ui/components/ScheduleSheets';
import { useColors } from '@/ui/theme';
import { radius, spacing, touch } from '@/ui/tokens';
import { useTypography } from '@/ui/typography';

// Plan Detail (DESIGN §7.9; FR-3.3b, FR-3.4, FR-4.5, FR-4.13, FR-4.15, D-48): the plan's header,
// its phases (each opens the builder), the 1RMs with their lock (AC-17), Push back and Pull
// forward, the schedule history with Undo, and the danger zone: End plan and Delete plan.
export default function PlanDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const view = usePlanDetail(id);
  const c = useColors();
  const type = useTypography();
  if (view.status === 'loading') return null;
  if (view.status === 'failed' || !view.plan) {
    return (
      <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: c.bg }]}>
        <View style={styles.content}>
          <BackHeader title="Plan" />
          <Text accessibilityRole="alert" style={[type.body, { color: c.ink }]}>
            {view.status === 'failed'
              ? 'Couldn’t load this plan. Close the app and open it again.'
              : 'This plan no longer exists.'}
          </Text>
        </View>
      </SafeAreaView>
    );
  }
  return <Detail plan={view.plan} />;
}

function Detail({ plan }: { plan: PlanDetailView }) {
  const c = useColors();
  const type = useTypography();
  const [request, setRequest] = useState<ScheduleRequest>(null);
  const editable = !plan.ended;
  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: c.bg }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <BackHeader title={plan.name} />
        <View style={styles.row}>
          <Text
            accessibilityLabel={`Status: ${plan.statusLabel}`}
            style={[type.label, styles.chip, { color: c.ink, borderColor: c.line }]}
          >
            {plan.statusLabel}
          </Text>
        </View>
        <PlanRibbon phases={plan.ribbon} currentWeek={plan.progress?.currentWeek ?? null} />
        {plan.progress && <ProgressMeter progress={plan.progress} variant="full" />}
        {plan.progress && (
          <Button
            label="View whole plan"
            variant="secondary"
            onPress={() => router.push(`/plan/${plan.planId}/overview`)}
          />
        )}

        <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.line }]}>
          <Text accessibilityRole="header" style={[type.title, { color: c.ink }]}>
            Phases
          </Text>
          {plan.phases.map((p) => (
            <Pressable
              key={p.id}
              accessibilityRole={editable ? 'button' : undefined}
              accessibilityLabel={`${p.name}, ${p.summary}`}
              accessibilityHint={editable ? 'Opens it in the plan builder' : undefined}
              disabled={!editable}
              onPress={() => router.push(`/plan/${plan.planId}/builder`)}
              style={styles.item}
            >
              <View style={styles.grow}>
                <Text style={[type.body, { color: p.type === 'deload' ? c.plateGreen : c.ink }]}>
                  {p.name}
                </Text>
                <Text style={[type.caption, { color: c.inkMuted }]}>{p.summary}</Text>
              </View>
              {editable && <Icon name="forward" color={c.inkMuted} size={20} />}
            </Pressable>
          ))}
          {editable && (
            <Button
              label="Edit plan"
              variant="secondary"
              onPress={() => router.push(`/plan/${plan.planId}/builder`)}
            />
          )}
        </View>

        <OneRms planId={plan.planId} />

        {plan.running && plan.shiftFromWorkoutId && (
          <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.line }]}>
            <Text accessibilityRole="header" style={[type.title, { color: c.ink }]}>
              Schedule
            </Text>
            <Text style={[type.body, { color: c.inkMuted }]}>
              Moves your next workout and every one after it.
            </Text>
            <View style={styles.actions}>
              <Button
                label="Push back"
                variant="secondary"
                onPress={() =>
                  setRequest({
                    kind: 'shift',
                    workoutId: plan.shiftFromWorkoutId!,
                    direction: 'back',
                  })
                }
              />
              <Button
                label="Pull forward"
                variant="secondary"
                onPress={() =>
                  setRequest({
                    kind: 'shift',
                    workoutId: plan.shiftFromWorkoutId!,
                    direction: 'forward',
                  })
                }
              />
            </View>
          </View>
        )}
        {plan.status !== 'draft' && <History planId={plan.planId} />}

        <View style={styles.danger}>
          <EndPlan planId={plan.planId} />
          <DeletePlanButton planId={plan.planId} name={plan.name} />
        </View>
      </ScrollView>
      <ScheduleSheets request={request} onClose={() => setRequest(null)} />
    </SafeAreaView>
  );
}

function OneRms({ planId }: { planId: string }) {
  const view = usePlanOneRms(planId);
  const { update } = useUpdatePlanSkill(planId);
  const [editing, setEditing] = useState<PlanOneRmView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const c = useColors();
  const type = useTypography();
  if (view.status !== 'ready' || !view.oneRms || view.oneRms.skills.length === 0) return null;
  const { unit } = view.oneRms;
  return (
    <>
      <OneRmSection
        oneRms={view.oneRms}
        onEdit={(skill) => {
          setError(null);
          setEditing(skill);
        }}
      />
      {error && (
        <Text accessibilityRole="alert" style={[type.body, { color: c.plateRedText }]}>
          {error}
        </Text>
      )}
      <NumberSheet
        visible={editing !== null}
        title={`${editing?.name ?? ''}: 1RM`}
        value={
          editing?.oneRmKg == null ? null : Number(toDisplay(editing.oneRmKg, unit).toFixed(2))
        }
        suffix={unit}
        step={editing?.increment ?? (unit === 'kg' ? 2.5 : 5)}
        note="A cautious guess is fine."
        onDone={(value) => {
          const skill = editing;
          setEditing(null);
          if (!skill || value === null) return;
          void update(skill.skillId, { oneRmKg: toKg(value, unit) }).then((o) =>
            setError(o.ok ? null : o.message),
          );
        }}
        onClose={() => setEditing(null)}
      />
    </>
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
    <>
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
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: spacing.screen, gap: spacing.cardGap, paddingBottom: spacing.xl },
  card: { borderWidth: 1, borderRadius: radius.card, padding: spacing.card, gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  item: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: touch.min },
  grow: { flexGrow: 1, flexShrink: 1 },
  chip: {
    borderWidth: 1,
    borderRadius: radius.chip,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  danger: { gap: spacing.sm, marginTop: spacing.lg },
});
