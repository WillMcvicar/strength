import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { takeLaunchReopen } from '@/features/launch';
import { useSamplePlan } from '@/features/samplePlan';
import { useScheduleActions } from '@/features/schedule';
import {
  useStartWorkout,
  useToday,
  type InProgressView,
  type TodayCardView,
  type TodayPlanView,
} from '@/features/today';
import { BottomBar } from '@/ui/components/BottomBar';
import { Button } from '@/ui/components/Button';
import { EmptyState } from '@/ui/components/EmptyState';
import { ExerciseCard } from '@/ui/components/ExerciseCard';
import { MenuSheet } from '@/ui/components/MenuSheet';
import { MissedCard } from '@/ui/components/MissedCard';
import { PlanRibbon } from '@/ui/components/PlanRibbon';
import { PrList } from '@/ui/components/PrList';
import { ProgressMeter } from '@/ui/components/ProgressMeter';
import { ScheduleSheets, type ScheduleRequest } from '@/ui/components/ScheduleSheets';
import { StatusChip } from '@/ui/components/StatusChip';
import { WeekStrip } from '@/ui/components/WeekStrip';
import { formatDay, formatSetCount, formatTime, formatVolume, spokenDay } from '@/ui/format';
import { useColors } from '@/ui/theme';
import { radius, spacing, touch } from '@/ui/tokens';
import { useTypography } from '@/ui/typography';

// Today (FR-7, DESIGN §7.2): one main card, chosen by `todayCard` in src/core, under the plan
// ribbon and progress meter. Missed workouts get a card above it (FR-7.6, C-14), and today's
// workout a ⋯ menu to move, skip or push the rest back. Banners (reviews, backups) arrive with
// the slices that build them.

export default function TodayScreen() {
  const c = useColors();
  const type = useTypography();
  const view = useToday();
  const { start, startAdHoc, starting } = useStartWorkout();
  const schedule = useScheduleActions();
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

  if (view.status === 'loading') return null;
  if (view.status === 'failed') {
    return (
      <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: c.bg }]}>
        <Text accessibilityRole="alert" style={[type.body, styles.padded, { color: c.ink }]}>
          Couldn&apos;t load today&apos;s workout. Close the app and open it again.
        </Text>
      </SafeAreaView>
    );
  }

  const { card, plan, unit, inProgress, missed, ended } = view;
  // §7.2: an in-progress session comes first. A planned one shows its workout card; an ad-hoc one
  // has only its own card.
  const adHocInProgress = inProgress !== null && card.kind !== 'in_progress';
  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: c.bg }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={[type.display, { color: c.ink }]}>
          Today
        </Text>
        {plan && <PlanSummary plan={plan} />}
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
                onPushBack={() =>
                  setRequest({ kind: 'shift', workoutId: missed[0]!.workoutId, direction: 'back' })
                }
              />
            ) : (
              <MainCard card={card} unit={unit} onMenu={() => setMenuOpen(true)} />
            )}
            {plan && <WeekStrip days={plan.week} />}
          </View>
        )}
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

/** FR-4.14, §7.2: the plan's last day has passed with workouts missed. */
function EndedCard({ onPushBack }: { onPushBack: () => void }) {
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
      <PlanRibbon phases={plan.ribbon} currentWeek={plan.currentWeek} />
      <Text style={[type.label, { color: c.ink }]}>{plan.header}</Text>
      <ProgressMeter progress={plan.progress} />
    </View>
  );
}

function MainCard({
  card,
  unit,
  onMenu,
}: {
  card: Exclude<TodayCardView, { kind: 'no_plan' }>;
  unit: 'kg' | 'lb';
  onMenu: () => void;
}) {
  const c = useColors();
  const type = useTypography();

  if (card.kind === 'rest') {
    return (
      <View style={styles.cardBody}>
        <Text accessibilityRole="header" style={[type.title, { color: c.ink }]}>
          Rest day
        </Text>
        {card.next ? (
          <Text
            accessibilityLabel={`Next: ${card.next.name}, ${spokenDay(card.next.date)}`}
            style={[type.body, { color: c.inkMuted }]}
          >
            Next: {card.next.name}, {formatDay(card.next.date)}
          </Text>
        ) : (
          <Text style={[type.body, { color: c.inkMuted }]}>No more workouts in this plan.</Text>
        )}
      </View>
    );
  }

  if (card.kind === 'completed') return <CompletedCard card={card} unit={unit} />;

  return (
    <View style={styles.cardBody}>
      <View style={styles.titleRow}>
        <Text accessibilityRole="header" style={[type.title, styles.title, { color: c.ink }]}>
          {card.name}
        </Text>
        {card.kind === 'workout' && (
          <Text
            accessibilityLabel={`About ${card.durationMin} minutes`}
            style={[type.label, { color: c.inkMuted }]}
          >
            ~{card.durationMin} min
          </Text>
        )}
        {card.kind === 'in_progress' && <StatusChip status="in_progress" />}
        {card.kind === 'workout' && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`More for ${card.name}`}
            onPress={onMenu}
            style={styles.more}
          >
            <Text style={[type.title, { color: c.ink }]}>⋯</Text>
          </Pressable>
        )}
      </View>
      {card.rows.map((row) => (
        <ExerciseCard
          key={row.exerciseId}
          name={row.name}
          groups={row.groups}
          unit={unit}
          inSuperset={row.inSuperset}
        />
      ))}
    </View>
  );
}

/** FR-7.5, §7.2: the finished workout's figures and PR chips, opening to its detail. */
function CompletedCard({
  card,
  unit,
}: {
  card: Extract<TodayCardView, { kind: 'completed' }>;
  unit: 'kg' | 'lb';
}) {
  const c = useColors();
  const type = useTypography();
  const done = card.session;
  const volume = done ? formatVolume(done.volumeKg, unit) : null;
  const sets = done ? formatSetCount(done.setsCompleted) : '';
  return (
    <View style={styles.cardBody}>
      <View style={styles.titleRow}>
        <Text accessibilityRole="header" style={[type.title, styles.title, { color: c.ink }]}>
          {card.name}
        </Text>
        <StatusChip status="completed" />
      </View>
      {done && volume && (
        <>
          <Text
            accessibilityLabel={`${done.durationMin} minutes, ${sets}, ${volume.spoken} lifted`}
            style={[type.body, { color: c.ink }]}
          >
            {done.durationMin} min · {sets} · {volume.shown}
          </Text>
          <PrList prs={done.prs} unit={unit} />
          <Button
            label="View session"
            variant="secondary"
            onPress={() => router.push(`/history/${done.sessionId}`)}
          />
        </>
      )}
    </View>
  );
}

function NoPlan() {
  const sample = useSamplePlan();
  return (
    <View>
      <EmptyState
        message="No plan yet. Pick a ready-made plan or build your own."
        actions={[
          // Slice 5 builds the Plans tab and Slice 12 the builder; both start from Plans.
          { label: 'Browse templates', onPress: () => router.push('/plans') },
          { label: 'Build a plan', onPress: () => router.push('/plans') },
        ]}
      />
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
  summary: { gap: spacing.sm },
  card: { borderWidth: 1, borderRadius: radius.card, padding: spacing.card, gap: spacing.md },
  cardBody: { gap: spacing.sm },
  titleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  title: { flexGrow: 1, flexShrink: 1 },
  more: {
    minWidth: touch.min,
    minHeight: touch.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
