// Session summary (FR-9.8, FR-10.2, DESIGN §7.7): duration, sets completed and total volume, the
// PRs it set (a first log is named, not celebrated, C-7), then the effort rating and a note. When
// it finished a cycle (or the program), Done leads into the oldest pending review (§7.7, D-6).
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useReviewAfterSession } from '@/features/reviews';
import { useSession, useSessionActions } from '@/features/session';
import { BottomBar } from '@/ui/components/BottomBar';
import { Button } from '@/ui/components/Button';
import { EffortPicker } from '@/ui/components/EffortPicker';
import { PrList } from '@/ui/components/PrList';
import { formatSetCount, formatTime, formatVolume } from '@/ui/format';
import { useColors } from '@/ui/theme';
import { radius, spacing, touch } from '@/ui/tokens';
import { useTypography } from '@/ui/typography';

/**
 * The summary replaced the session modal, so going back reaches the Today that opened it. A new
 * Today is pushed only if there's nothing behind (e.g. opened from a notification).
 */
function backToToday() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

export default function SessionSummaryScreen() {
  // `ended`: finishSession's endedAtLastActivity, passed on by the session screen (D-45).
  const { id, ended } = useLocalSearchParams<{ id: string; ended?: string }>();
  const view = useSession(id);
  const actions = useSessionActions(id);
  const reviewId = useReviewAfterSession(id);
  const c = useColors();
  const type = useTypography();
  const [notes, setNotes] = useState<string | null>(null);

  if (view.status === 'loading') return null;
  const session = view.status === 'ready' ? view.session : null;
  if (!session || !session.endedAt) {
    return (
      <SafeAreaView style={[styles.screen, { backgroundColor: c.bg }]}>
        <View style={styles.content}>
          <Text accessibilityRole="alert" style={[type.body, { color: c.ink }]}>
            Couldn’t show this workout’s summary.
          </Text>
          <Button label="Back to Today" onPress={backToToday} />
        </View>
      </SafeAreaView>
    );
  }

  const minutes = session.durationMin ?? 0;
  const volume = formatVolume(session.volumeKg, session.unit);
  const sets = formatSetCount(session.setsCompleted);
  const done = async () => {
    if (notes !== null) await actions.details({ notes });
    if (reviewId) router.replace(`/review/${reviewId}`);
    else backToToday();
  };

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: c.bg }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={[type.display, { color: c.ink }]}>
          Workout finished
        </Text>
        <Text style={[type.title, { color: c.ink }]}>
          {session.name} · {minutes} min
        </Text>
        {(ended === 'set' || ended === 'start') && (
          // D-45: Finish came 2 hours or more after the last set, so the session ended there.
          <Text style={[type.body, { color: c.inkMuted }]}>
            Ended at {formatTime(session.endedAt)},{' '}
            {ended === 'set' ? 'your last set' : 'when it started'}
          </Text>
        )}
        <View
          accessible
          accessibilityLabel={`${sets}, ${volume.spoken} lifted`}
          style={[styles.figures, { backgroundColor: c.surface, borderColor: c.line }]}
        >
          <Text style={[type.scoreboard, { color: c.ink }]}>{sets}</Text>
          <Text style={[type.scoreboard, { color: c.ink }]}>{volume.shown}</Text>
        </View>
        <PrList prs={session.prs} unit={session.unit} />
        <EffortPicker value={session.rpe} onPick={(rpe) => void actions.details({ rpe })} />
        <Text style={[type.label, { color: c.inkMuted }]}>Note</Text>
        <TextInput
          accessibilityLabel="Session note"
          multiline
          value={notes ?? session.notes ?? ''}
          onChangeText={setNotes}
          placeholder="How did it go?"
          placeholderTextColor={c.inkMuted}
          style={[
            type.body,
            styles.input,
            { color: c.ink, backgroundColor: c.surfaceSunk, borderColor: c.line },
          ]}
        />
      </ScrollView>
      <BottomBar>
        <Button label="Done" onPress={() => void done()} />
      </BottomBar>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: spacing.screen, gap: spacing.cardGap },
  figures: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-around',
    gap: spacing.md,
    borderWidth: 1,
    borderRadius: radius.card,
    padding: spacing.card,
  },
  input: {
    minHeight: touch.min * 2,
    borderWidth: 1,
    borderRadius: radius.button,
    padding: spacing.sm,
    textAlignVertical: 'top',
  },
});
