// Today's main card (FR-7.2–7.5, DESIGN §7.2): a rest day with the next workout, today's workout
// with its exercises and loads and a ⋯ menu, a workout in progress, or a finished one with its
// figures and PR chips.
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { TodayCardView } from '@/features/today';

import { formatDay, formatSetCount, formatVolume, spokenDay } from '../format';
import { useColors } from '../theme';
import { spacing, touch } from '../tokens';
import { useTypography } from '../typography';
import { Button } from './Button';
import { ExerciseCard } from './ExerciseCard';
import { PrList } from './PrList';
import { StatusChip } from './StatusChip';

/** Today's main card (§7.2): a rest day, today's workout or one in progress, or one done. */
export function MainCard({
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

const styles = StyleSheet.create({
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
