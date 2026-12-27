import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useBackupReminder, useExport } from '@/features/backup';
import { useCreatePlan } from '@/features/builderActions';
import { takeLaunchReopen } from '@/features/launch';
import { usePendingReview } from '@/features/reviews';
import { useSamplePlan } from '@/features/samplePlan';
import { useScheduleActions } from '@/features/schedule';
import { useDismissTip } from '@/features/tips';
import {
  DELOAD_TIP,
  useStartWorkout,
  useToday,
  type InProgressView,
  type TodayPlanView,
} from '@/features/today';
import { Banner } from '@/ui/components/Banner';
import { BottomBar } from '@/ui/components/BottomBar';
import { Button } from '@/ui/components/Button';
import { EmptyState } from '@/ui/components/EmptyState';
import { LinkRow } from '@/ui/components/LinkRow';
import { MenuSheet } from '@/ui/components/MenuSheet';
import { MissedCard } from '@/ui/components/MissedCard';
import { PlanRibbon } from '@/ui/components/PlanRibbon';
import { ProgressMeter } from '@/ui/components/ProgressMeter';
import { ScheduleSheets, type ScheduleRequest } from '@/ui/components/ScheduleSheets';
import { TipCard } from '@/ui/components/TipCard';
import { MainCard } from '@/ui/components/TodayCard';
import { WeekStrip } from '@/ui/components/WeekStrip';
import { formatDay, formatTime, spokenDay } from '@/ui/format';
import { useColors } from '@/ui/theme';
import { radius, spacing } from '@/ui/tokens';
import { useTypography } from '@/ui/typography';

// Today (FR-7, DESIGN §7.2): one main card, chosen by `todayCard` in src/core, under the plan
// ribbon and progress meter. Missed workouts get a card above it (FR-7.6, C-14), and today's
// workout a ⋯ menu to move, skip or push the rest back. A pending review's banner sits above
// them (FR-7.2a), then the backup reminder's (FR-12.8).

export default function TodayScreen() {
  const c = useColors();
  const type = useTypography();
  const view = useToday();
  const pending = usePendingReview();
  const reviewId = pending.status === 'ready' && pending.review ? pending.review.reviewId : null;
  const { start, startAdHoc, starting } = useStartWorkout();
  const schedule = useScheduleActions();
  const backup = useBackupReminder();
  const { exportData } = useExport();
  const dismissTip = useDismissTip();
  const [message, setMessage] = useState<string | null>(null);
  const [request, setRequest] = useState<ScheduleRequest>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const inProgressId = view.status === 'ready' ? (view.inProgress?.sessionId ?? null) : null;

  useEffect(() => {
    // §7.1 launch rule 4: a session left in progress reopens once per launch (FR-9.10).
    if (view.status !== 'ready' || !takeLaunchReopen()) return;
    if (inProgressId) router.push(`/session/${inProgressId}`);
  }, [view.status, inProgressId]);

  const open = async (
    started: Promise<{ ok: true; sessionId: string } | { ok: false; message: string }>,
  ) => {
    const result = await started;
    if (result.ok) {
      setMessage(null);
      router.push(`/session/${result.sessionId}`);
    } else {
      setMessage(result.message);
    }
  };

  // FR-12.8: a finished export clears the banner by itself.
  const exportFromBanner = async () => {
    const outcome = await exportData();
    if (outcome) setMessage(outcome.ok ? null : outcome.message);
  };

  if (view.status === 'loading') return null;
  if (view.status === 'failed') {
    return (
      <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: c.bg }]}>
        <Text accessibilityRole="alert" style={[type.body, styles.padded, { color: c.ink }]}>
          Couldn’t load today’s workout. Close the app and open it again.
        </Text>
      </SafeAreaView>
    );
  }

  const { card, plan, unit, inProgress, missed, ended, unplanned, today } = view;
  // §7.2: an in-progress session comes first. A planned one shows its workout card; an ad-hoc one
  // has only its own card.
  const adHocInProgress = inProgress !== null && card.kind !== 'in_progress';
  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: c.bg }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.titleRow}>
          <Text accessibilityRole="header" style={[type.display, { color: c.ink }]}>
            Today
          </Text>
          <Text accessibilityLabel={spokenDay(today)} style={[type.label, { color: c.inkMuted }]}>
            {formatDay(today)}
          </Text>
        </View>
        {plan && <PlanSummary plan={plan} />}
        {pending.status === 'ready' && pending.review && (
          <Banner
            tone="attention"
            icon="flag"
            message={pending.review.message}
            action={{
              label: 'Review',
              onPress: () => router.push(`/review/${pending.review!.reviewId}`),
            }}
          />
        )}
        {backup.due && (
          <Banner
            tone="info"
            icon="flag"
            message="Back up your data"
            action={{ label: 'Export', onPress: () => void exportFromBanner() }}
            dismiss={{ label: 'Dismiss backup reminder', onPress: () => void backup.dismiss() }}
          />
        )}
        {plan?.deloadTip && (
          <TipCard tip={DELOAD_TIP} onDismiss={() => void dismissTip(DELOAD_TIP)} />
        )}
        {message && (
          <Text accessibilityRole="alert" style={[type.body, { color: c.plateRedText }]}>
            {message}
          </Text>
        )}
        {inProgress && <InProgressNote session={inProgress} />}
        <MissedCard
          missed={missed}
          canDoNow={!inProgress}
          busy={schedule.busy}
          onDoNow={(id) => void open(schedule.doNow(id))}
          onMove={(id) => setRequest({ kind: 'move', workoutId: id })}
          onSkip={(id) => setRequest({ kind: 'skip', workoutId: id })}
          onOpen={(id) => router.push(`/workout/${id}`)}
        />
        {adHocInProgress ? null : card.kind === 'no_plan' ? (
          <NoPlan />
        ) : (
          <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.line }]}>
            {ended && card.kind === 'rest' && missed[0] ? (
              <EndedCard
                onFinish={reviewId ? () => router.push(`/review/${reviewId}`) : null}
                onPushBack={() =>
                  setRequest({ kind: 'shift', workoutId: missed[0]!.workoutId, direction: 'back' })
                }
              />
            ) : (
              <MainCard
                card={card}
                unit={unit}
                startsOn={plan?.startsOn}
                onMenu={() => setMenuOpen(true)}
              />
            )}
            {plan && (
              <View style={[styles.strip, { borderColor: c.line }]}>
                <WeekStrip days={plan.week} startsOn={plan.startsOn} />
              </View>
            )}
          </View>
        )}
        {unplanned.map((s) => (
          <LinkRow
            key={s.sessionId}
            label={`${s.name} done`}
            value={`${s.durationMin} min`}
            onPress={() => router.push(`/history/${s.sessionId}`)}
          />
        ))}
        {!inProgress && (
          <Button
            label="Log a workout without a plan"
            variant="ghost"
            disabled={starting}
            onPress={() => void open(startAdHoc())}
          />
        )}
      </ScrollView>
      {inProgress ? (
        <BottomBar>
          <Button label="Resume" onPress={() => router.push(`/session/${inProgress.sessionId}`)} />
        </BottomBar>
      ) : (
        card.kind === 'workout' && (
          <BottomBar>
            <Button
              label="Start workout"
              disabled={starting}
              onPress={() => void open(start(card.workoutId))}
            />
          </BottomBar>
        )
      )}
      {card.kind === 'workout' && (
        <MenuSheet
          visible={menuOpen}
          title={card.name}
          actions={[
            {
              label: 'Move',
              onPress: () => setRequest({ kind: 'move', workoutId: card.workoutId }),
            },
            {
              label: 'Skip',
              onPress: () => setRequest({ kind: 'skip', workoutId: card.workoutId }),
            },
            {
              label: 'Push rest back',
              onPress: () =>
                setRequest({ kind: 'shift', workoutId: card.workoutId, direction: 'back' }),
            },
          ]}
          onClose={() => setMenuOpen(false)}
        />
      )}
      <ScheduleSheets request={request} onClose={() => setRequest(null)} />
    </SafeAreaView>
  );
}

/**
 * FR-4.14, §7.2: the plan's last day has passed with workouts missed. Finish plan opens the
 * oldest pending review, which leads on to the Final Review (D-6).
 */
function EndedCard({
  onFinish,
  onPushBack,
}: {
  onFinish: (() => void) | null;
  onPushBack: () => void;
}) {
  const c = useColors();
  const type = useTypography();
  return (
    <View style={styles.cardBody}>
      <Text accessibilityRole="header" style={[type.title, { color: c.ink }]}>
        Your plan’s last day has passed.
      </Text>
      <Text style={[type.body, { color: c.inkMuted }]}>
        Push the rest back to do the workouts you missed.
      </Text>
      {onFinish && <Button label="Finish plan" onPress={onFinish} />}
      <Button label="Push rest back" variant="secondary" onPress={onPushBack} />
    </View>
  );
}

function InProgressNote({ session }: { session: InProgressView }) {
  const c = useColors();
  const type = useTypography();
  return (
    <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.plateBlue }]}>
      <Text accessibilityRole="header" style={[type.title, { color: c.ink }]}>
        {session.name}
      </Text>
      <Text style={[type.body, { color: c.ink }]}>
        Workout in progress, started {formatTime(session.startedAt)}
      </Text>
    </View>
  );
}

function PlanSummary({ plan }: { plan: TodayPlanView }) {
  const c = useColors();
  const type = useTypography();
  return (
    <View style={styles.summary}>
      <PlanRibbon
        phases={plan.ribbon}
        currentWeek={plan.currentWeek}
        onPress={() => router.push(`/plan/${plan.planId}`)}
      />
      <Text style={[type.label, { color: c.ink }]}>{plan.header}</Text>
      <ProgressMeter progress={plan.progress} showWeek={false} />
    </View>
  );
}

function NoPlan() {
  const c = useColors();
  const type = useTypography();
  const sample = useSamplePlan();
  const { create, busy } = useCreatePlan();
  const [failed, setFailed] = useState(false);
  // FR-2.4: straight into the builder, as onboarding and the Plans tab do.
  const build = async () => {
    if (busy) return;
    const id = await create();
    setFailed(id === null);
    if (id !== null) router.push(`/plan/${id}/builder`);
  };
  return (
    <View>
      <EmptyState
        icon="dumbbell"
        message="No plan yet. Pick a ready-made plan or build your own."
        actions={[
          { label: 'Browse templates', onPress: () => router.push('/plans') },
          { label: 'Build a plan', onPress: () => void build() },
        ]}
      />
      {failed && (
        <Text accessibilityRole="alert" style={[type.body, { color: c.plateRedText }]}>
          Couldn’t start a new plan. Try again.
        </Text>
      )}
      {__DEV__ && (
        <Button
          label="Load sample plan (dev)"
          variant="ghost"
          disabled={sample.loading}
          onPress={() => void sample.load()}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  padded: { padding: spacing.screen },
  content: { padding: spacing.screen, gap: spacing.cardGap },
  titleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  strip: { borderTopWidth: 1, paddingTop: spacing.cardGap },
  summary: { gap: spacing.sm },
  card: { borderWidth: 1, borderRadius: radius.card, padding: spacing.card, gap: spacing.md },
  cardBody: { gap: spacing.sm },
});
