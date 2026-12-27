// Cycle Review and Final Review (FR-3.8, FR-3.9, DESIGN §7.8): per skill, Accept, Keep or ✎ a
// value (a lower one is confirmed first), then "Increase all", "Keep all current" or "Later".
// After it: the next pending review, else the Program Summary after the Final Review, else Today.
// `ending`: opened from the End plan sheet's "Review now", so the plan ends after the last one.
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { formatLoad } from '@/core';
import {
  defaultChoice,
  editedKg,
  primaryLabel,
  resolveChoices,
  useReview,
  useReviewActions,
  type AfterReview,
  type ReviewChoice,
  type ReviewItemView,
  type ReviewView,
} from '@/features/reviews';
import { BottomBar } from '@/ui/components/BottomBar';
import { Button } from '@/ui/components/Button';
import { ConfirmSheet } from '@/ui/components/ConfirmSheet';
import { NumberSheet } from '@/ui/components/NumberSheet';
import { ReviewItem } from '@/ui/components/ReviewItem';
import { TipCard } from '@/ui/components/TipCard';
import { displayValue } from '@/ui/format';
import { useColors } from '@/ui/theme';
import { spacing } from '@/ui/tokens';
import { useTypography } from '@/ui/typography';

function toToday() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

export default function ReviewScreen() {
  const { id, ending } = useLocalSearchParams<{ id: string; ending?: string }>();
  const view = useReview(id);
  const c = useColors();
  const type = useTypography();

  if (view.status === 'loading') return null;
  const review = view.status === 'ready' ? view.review : null;
  if (!review || review.status !== 'pending') {
    return (
      <SafeAreaView style={[styles.screen, { backgroundColor: c.bg }]}>
        <View style={styles.content}>
          <Text accessibilityRole="alert" style={[type.body, { color: c.ink }]}>
            {view.status === 'failed'
              ? 'Couldn’t load this review. Close the app and open it again.'
              : review
                ? 'This review is already done.'
                : 'This review is no longer waiting: its cycle has workouts left to do.'}
          </Text>
          <Button label="Back to Today" onPress={toToday} />
        </View>
      </SafeAreaView>
    );
  }
  // A new review gets fresh choices.
  return <Review key={review.id} review={review} ending={ending === '1'} />;
}

function Review({ review, ending }: { review: ReviewView; ending: boolean }) {
  const c = useColors();
  const type = useTypography();
  const actions = useReviewActions();
  const [choices, setChoices] = useState<Record<string, ReviewChoice>>(() =>
    Object.fromEntries(review.items.map((item) => [item.skillId, defaultChoice(item)])),
  );
  const [editing, setEditing] = useState<ReviewItemView | null>(null);
  const [lowering, setLowering] = useState<{ item: ReviewItemView; kg: number } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const choose = (skillId: string, choice: ReviewChoice) =>
    setChoices((all) => ({ ...all, [skillId]: choice }));
  // The figures can refresh while the screen is open (D-21).
  const current = resolveChoices(review.items, choices);

  const go = (next: AfterReview) => {
    if (next.to === 'review') {
      router.replace(`/review/${next.reviewId}${ending ? '?ending=1' : ''}`);
    } else if (next.to === 'summary') {
      router.replace(`/plan/${next.planId}/summary`);
    } else {
      toToday();
    }
  };
  const submit = async (all: Record<string, ReviewChoice>) => {
    const outcome = await actions.complete(review.id, all, ending);
    if (outcome.ok) go(outcome.next);
    else setMessage(outcome.message);
  };
  const keepAll = () =>
    submit(Object.fromEntries(review.items.map((item) => [item.skillId, { decision: 'kept' }])));

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: c.bg }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={[type.display, { color: c.ink }]}>
          {review.title}
        </Text>
        <Text style={[type.body, { color: c.inkMuted }]}>{review.summary}</Text>
        {review.mostlyMissed && (
          <Text style={[type.body, { color: c.ink }]}>
            You did fewer than half of this cycle’s sessions. The suggestions don’t allow for that,
            so keep your current 1RMs if you’d rather repeat these loads.
          </Text>
        )}
        {review.showTip && (
          <TipCard tip="tip_first_review" onDismiss={() => void actions.dismissTip()} />
        )}
        {!review.isOldest && (
          <Text accessibilityRole="alert" style={[type.body, { color: c.ink }]}>
            Finish your earlier review first.
          </Text>
        )}
        {message && (
          <Text accessibilityRole="alert" style={[type.body, { color: c.plateRedText }]}>
            {message}
          </Text>
        )}
        {review.items.length === 0 && (
          <Text style={[type.body, { color: c.ink }]}>No 1RMs to review in this plan.</Text>
        )}
        {review.items.map((item) => (
          <ReviewItem
            key={item.skillId}
            item={item}
            unit={review.unit}
            choice={current[item.skillId] ?? defaultChoice(item)}
            onChoose={(choice) => choose(item.skillId, choice)}
            onEdit={() => setEditing(item)}
            disabled={actions.busy}
          />
        ))}
      </ScrollView>
      <BottomBar>
        <Button
          label={primaryLabel(review.items, current)}
          disabled={actions.busy || !review.isOldest}
          onPress={() => void submit(current)}
        />
        <View style={styles.secondary}>
          <View style={styles.half}>
            <Button
              label="Keep all current"
              variant="secondary"
              disabled={actions.busy || !review.isOldest}
              onPress={() => void keepAll()}
            />
          </View>
          {/* FR-3.8: Later leaves the review pending; Today's banner reopens it. */}
          <View style={styles.half}>
            <Button label="Later" variant="ghost" disabled={actions.busy} onPress={toToday} />
          </View>
        </View>
      </BottomBar>
      {editing && (
        <NumberSheet
          visible
          title={`New ${editing.name} 1RM`}
          value={displayValue(editing.suggestedOneRmKg ?? editing.previousOneRmKg, review.unit)}
          suffix={review.unit}
          step={review.increment}
          note={`Current: ${formatLoad(editing.previousOneRmKg, review.unit)}`}
          onDone={(value) => {
            const item = editing;
            setEditing(null);
            if (value === null || value <= 0) return;
            // Compared as the sheet shows them, so an unchanged value stays unchanged (§3.1).
            const previous = displayValue(item.previousOneRmKg, review.unit);
            const suggested =
              item.suggestedOneRmKg === null
                ? null
                : displayValue(item.suggestedOneRmKg, review.unit);
            if (value === previous) choose(item.skillId, { decision: 'kept' });
            else if (value === suggested) choose(item.skillId, { decision: 'accepted' });
            // FR-3.8: a lower value is allowed after a confirmation.
            else if (value < previous) setLowering({ item, kg: editedKg(value, review.unit) });
            else
              choose(item.skillId, { decision: 'edited', oneRmKg: editedKg(value, review.unit) });
          }}
          onClose={() => setEditing(null)}
        />
      )}
      <ConfirmSheet
        visible={lowering !== null}
        title={
          lowering
            ? `Lower your ${lowering.item.name.toLowerCase()} 1RM to ${formatLoad(lowering.kg, review.unit)}?`
            : ''
        }
        message={
          review.kind === 'final'
            ? 'Your next plan will start from the lower value.'
            : 'Loads from the next cycle will drop.'
        }
        confirmLabel={lowering ? `Lower to ${formatLoad(lowering.kg, review.unit)}` : 'Lower'}
        onConfirm={() => {
          if (lowering) {
            choose(lowering.item.skillId, { decision: 'edited', oneRmKg: lowering.kg });
          }
          setLowering(null);
        }}
        onCancel={() => setLowering(null)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: spacing.screen, gap: spacing.cardGap },
  half: { flexGrow: 1, flexBasis: 140 },
  secondary: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
});
