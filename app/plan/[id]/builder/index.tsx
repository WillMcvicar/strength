import { router, useLocalSearchParams } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  usePlanBuilder,
  type BuilderDeloadView,
  type BuilderTrainingPhaseView,
  type BuilderView,
} from '@/features/builder';
import { useBuilderActions, type BlueprintEdit } from '@/features/builderActions';
import type { Outcome } from '@/features/schedule';
import { Icon } from '@/ui/components/Icon';
import { BackHeader } from '@/ui/components/BackHeader';
import { BottomBar } from '@/ui/components/BottomBar';
import { AddDeloadSheet, DeloadSheet, PhaseSheet, RuleSheet } from '@/ui/components/BuilderSheets';
import { Button } from '@/ui/components/Button';
import { ConfirmSheet } from '@/ui/components/ConfirmSheet';
import { DeletePlanButton } from '@/ui/components/DeletePlanButton';
import { InfoTip } from '@/ui/components/InfoTip';
import { PlanRibbon } from '@/ui/components/PlanRibbon';
import { ScheduleEditor } from '@/ui/components/ScheduleEditor';
import { Stepper } from '@/ui/components/Stepper';
import { TextSheet } from '@/ui/components/TextSheet';
import { useColors } from '@/ui/theme';
import { radius, spacing, touch } from '@/ui/tokens';
import { useTypography } from '@/ui/typography';

// The Plan builder (DESIGN §7.10; FR-2.4–2.7, FR-2.9, FR-2.11, FR-2.12, FR-3.3b, FR-3.5, C-5, D-48):
// one scrolling editor in the SRS §5 order (plan, phases, workouts, schedule, progression). Every
// change saves as it is made. Save checks the plan; a draft then goes to Plan setup.
export default function PlanBuilderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const view = usePlanBuilder(id);
  const c = useColors();
  const type = useTypography();
  if (view.status === 'loading') return null;
  if (view.status === 'failed' || !view.builder || view.builder.ended) {
    return (
      <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: c.bg }]}>
        <View style={styles.content}>
          <BackHeader title="Edit plan" />
          <Text accessibilityRole="alert" style={[type.body, { color: c.ink }]}>
            {view.status === 'failed'
              ? 'Couldn’t load this plan. Close the app and open it again.'
              : view.builder
                ? 'This plan has ended, so it can’t be changed.'
                : 'This plan no longer exists.'}
          </Text>
        </View>
      </SafeAreaView>
    );
  }
  return <Builder builder={view.builder} />;
}

type Sheet =
  | { kind: 'name' }
  | { kind: 'phase'; phaseId: string }
  | { kind: 'rule'; phaseId: string; skillId: string | null }
  | { kind: 'deload'; deloadId: string }
  | { kind: 'add_deload' }
  | { kind: 'remove_deload'; deloadId: string }
  | { kind: 'add_workout'; phaseId: string }
  | { kind: 'rest_week' }
  | null;

const reason = (o: Outcome<object>) => (o.ok ? null : o.message);
const trim = (n: number) => Number(n.toFixed(2));

function Builder({ builder: b }: { builder: BuilderView }) {
  const c = useColors();
  const type = useTypography();
  const { from } = useLocalSearchParams<{ from?: string }>();
  const actions = useBuilderActions(b.planId);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [error, setError] = useState<string | null>(null);
  const [showIssues, setShowIssues] = useState(false);
  const close = () => setSheet(null);
  const edit = (change: BlueprintEdit) => actions.edit(change);
  const run = (change: BlueprintEdit) =>
    void edit(change).then((o) => setError(o.ok ? null : o.message));

  const toSetup = () =>
    from === 'setup' ? router.back() : router.replace(`/plan/${b.planId}/setup`);
  const save = () => {
    if (!b.draft) return router.back();
    if (b.issues.some((i) => i.blocking)) return setShowIssues(true);
    if (b.issues.length > 0) return setSheet({ kind: 'rest_week' });
    toSetup();
  };

  const phaseOf = (id: string) => b.phases.find((p) => p.id === id);
  const deloadOf = (id: string) => b.deloads.find((d) => d.id === id);
  const openSheet = sheet;

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: c.bg }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <BackHeader title="Edit plan" />
        {error && (
          <Text accessibilityRole="alert" style={[type.body, { color: c.plateRedText }]}>
            {error}
          </Text>
        )}
        {showIssues && b.issues.length > 0 && (
          <View
            accessibilityRole="alert"
            style={[styles.card, { borderColor: c.plateRed, backgroundColor: c.surface }]}
          >
            <Text style={[type.title, { color: c.ink }]}>Before you save</Text>
            {b.issues.map((i, index) => (
              // Two workouts can share a name, and so a message.
              <Text key={index} style={[type.body, { color: c.ink }]}>
                {i.blocking ? '! ' : '• '}
                {i.message}
              </Text>
            ))}
          </View>
        )}

        <Card>
          <Row
            label="Name"
            value={b.name}
            spoken={`Plan name: ${b.name}. Rename`}
            onPress={() => setSheet({ kind: 'name' })}
          />
          <Stepper
            info={<InfoTip term="tm_percent" />}
            label="Training max, % of 1RM"
            value={`${trim(b.tmPercent * 100)}%`}
            disabled={!b.rulesOpen}
            canDecrease={b.tmPercent > 0.5}
            canIncrease={b.tmPercent < 1}
            onDecrease={() =>
              run({ kind: 'plan', tmPercent: Math.round((b.tmPercent - 0.025) * 1000) / 1000 })
            }
            onIncrease={() =>
              run({ kind: 'plan', tmPercent: Math.round((b.tmPercent + 0.025) * 1000) / 1000 })
            }
          />
          {!b.rulesOpen && (
            <Text style={[type.caption, { color: c.inkMuted }]}>
              TM % and increase rules are fixed once you’ve logged a workout in this plan.
            </Text>
          )}
        </Card>

        <Card title="Phases">
          <PlanRibbon phases={b.ribbon} currentWeek={null} />
          <Text style={[type.label, { color: c.inkMuted }]}>{b.totalWeeks} weeks</Text>
          {b.rows.map((row) =>
            row.kind === 'training' ? (
              <PhaseRows
                key={row.phase.id}
                phase={row.phase}
                onPhase={() => setSheet({ kind: 'phase', phaseId: row.phase.id })}
                onDeload={(deloadId) => setSheet({ kind: 'deload', deloadId })}
              />
            ) : (
              <DeloadRow
                key={row.deload.id}
                deload={row.deload}
                onPress={() => setSheet({ kind: 'deload', deloadId: row.deload.id })}
              />
            ),
          )}
          {b.draft && (
            <Button
              label="Add deload"
              variant="secondary"
              onPress={() => setSheet({ kind: 'add_deload' })}
            />
          )}
        </Card>

        {b.phases.map((p) => (
          <View key={p.id} style={styles.section}>
            <Card title={`${p.name} · workouts`}>
              {p.workouts.map((w) => (
                <Pressable
                  key={w.id}
                  accessibilityRole="button"
                  accessibilityLabel={`${w.name}, ${w.exercises}, ${w.usedOn}`}
                  accessibilityHint="Opens the workout"
                  onPress={() => router.push(`/plan/${b.planId}/builder/${w.id}`)}
                  style={[styles.item, { borderColor: c.line }]}
                >
                  <View style={styles.grow}>
                    <Text style={[type.body, { color: c.ink }]}>{w.name}</Text>
                    <Text style={[type.caption, { color: c.inkMuted }]}>{w.usedOn}</Text>
                  </View>
                  <Text style={[type.label, { color: c.inkMuted }]}>{w.exercises}</Text>
                  <Icon name="forward" color={c.inkMuted} size={20} />
                </Pressable>
              ))}
              <Button
                label="Add workout"
                variant="secondary"
                onPress={() => setSheet({ kind: 'add_workout', phaseId: p.id })}
              />
            </Card>
            <ScheduleEditor
              phase={p}
              draft={b.draft}
              weekStart={b.weekStart}
              onEdit={edit}
              onError={setError}
            />
            <Progression
              phase={p}
              rulesOpen={b.rulesOpen}
              onRule={(skillId) => setSheet({ kind: 'rule', phaseId: p.id, skillId })}
            />
          </View>
        ))}
        {b.draft && <DeletePlanButton planId={b.planId} name={b.name} />}
      </ScrollView>
      <BottomBar>
        <Button label={b.draft ? 'Save and set up' : 'Done'} onPress={save} />
      </BottomBar>

      <TextSheet
        visible={openSheet?.kind === 'name'}
        title="Plan name"
        initial={b.name}
        saveLabel="Rename"
        onSave={(name) => {
          close();
          run({ kind: 'plan', name });
        }}
        onClose={close}
      />
      <TextSheet
        visible={openSheet?.kind === 'add_workout'}
        title="New workout’s name"
        initial=""
        saveLabel="Create workout"
        onSave={(name) => {
          if (openSheet?.kind !== 'add_workout') return;
          close();
          void edit({ kind: 'add_workout', phaseId: openSheet.phaseId, name }).then((o) => {
            setError(reason(o));
            if (o.ok && o.createdId) router.push(`/plan/${b.planId}/builder/${o.createdId}`);
          });
        }}
        onClose={close}
      />
      {openSheet?.kind === 'phase' && phaseOf(openSheet.phaseId) && (
        <PhaseSheet
          phase={phaseOf(openSheet.phaseId)!}
          draft={b.draft}
          rulesOpen={b.rulesOpen}
          onSave={async (patch) =>
            reason(await edit({ kind: 'phase', phaseId: openSheet.phaseId, ...patch }))
          }
          onEditRule={() => setSheet({ kind: 'rule', phaseId: openSheet.phaseId, skillId: null })}
          onClose={close}
        />
      )}
      {openSheet?.kind === 'rule' && phaseOf(openSheet.phaseId) && (
        <RuleSheet
          {...ruleProps(phaseOf(openSheet.phaseId)!, openSheet.skillId)}
          unit={b.unit}
          increment={b.increment}
          onSave={async (rule) =>
            reason(
              await edit(
                openSheet.skillId === null
                  ? { kind: 'phase', phaseId: openSheet.phaseId, rule: rule! }
                  : {
                      kind: 'lift_rule',
                      phaseId: openSheet.phaseId,
                      skillId: openSheet.skillId,
                      rule,
                    },
              ),
            )
          }
          onClose={close}
        />
      )}
      {openSheet?.kind === 'deload' && deloadOf(openSheet.deloadId) && (
        <DeloadSheet
          deload={deloadOf(openSheet.deloadId)!}
          draft={b.draft}
          onSave={async (patch) =>
            reason(await edit({ kind: 'deload', phaseId: openSheet.deloadId, ...patch }))
          }
          onRemove={() => setSheet({ kind: 'remove_deload', deloadId: openSheet.deloadId })}
          onOpenWorkout={(workoutId) => router.push(`/plan/${b.planId}/builder/${workoutId}`)}
          onClose={close}
        />
      )}
      {openSheet?.kind === 'add_deload' && (
        <AddDeloadSheet
          totalWeeks={b.totalWeeks}
          onAdd={async (afterWeek, length) => reason(await actions.addDeload(afterWeek, length))}
          onClose={close}
        />
      )}
      <ConfirmSheet
        visible={openSheet?.kind === 'remove_deload'}
        title="Remove this deload?"
        message="The weeks either side of it join up again."
        confirmLabel="Remove deload"
        destructive
        onConfirm={() => {
          if (openSheet?.kind !== 'remove_deload') return;
          close();
          void actions.removeDeload(openSheet.deloadId).then((o) => setError(reason(o)));
        }}
        onCancel={close}
      />
      <ConfirmSheet
        visible={openSheet?.kind === 'rest_week'}
        title="Keep a rest week?"
        message={b.issues.map((i) => i.message).join(' ')}
        confirmLabel="Keep it and set up"
        cancelLabel="Go back"
        onConfirm={() => {
          close();
          toSetup();
        }}
        onCancel={close}
      />
    </SafeAreaView>
  );
}

function ruleProps(phase: BuilderTrainingPhaseView, skillId: string | null) {
  if (skillId === null) return { title: `${phase.name}: suggested increase`, rule: phase.rule };
  const lift = phase.lifts.find((l) => l.skillId === skillId);
  return {
    title: `${lift?.name ?? 'Lift'}: suggested increase`,
    rule: lift?.rule ?? null,
    allowSame: true,
  };
}

function Card({ title, children }: { title?: string; children: ReactNode }) {
  const c = useColors();
  const type = useTypography();
  return (
    <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.line }]}>
      {title && (
        <Text accessibilityRole="header" style={[type.title, { color: c.ink }]}>
          {title}
        </Text>
      )}
      {children}
    </View>
  );
}

function Row({
  label,
  value,
  spoken,
  onPress,
}: {
  label: string;
  value: string;
  spoken: string;
  onPress?: () => void;
}) {
  const c = useColors();
  const type = useTypography();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken}
      disabled={!onPress}
      onPress={onPress}
      style={styles.item}
    >
      <Text style={[type.label, { color: c.inkMuted }]}>{label}</Text>
      <Text style={[type.body, styles.grow, { color: c.ink }]}>{value}</Text>
      {onPress && <Icon name="forward" color={c.inkMuted} size={20} />}
    </Pressable>
  );
}

function PhaseRows({
  phase,
  onPhase,
  onDeload,
}: {
  phase: BuilderTrainingPhaseView;
  onPhase: () => void;
  onDeload: (deloadId: string) => void;
}) {
  const c = useColors();
  const type = useTypography();
  return (
    <View>
      <Row
        label={phase.name}
        value={phase.summary}
        spoken={`${phase.name}, ${phase.summary.replace(' wk', ' weeks').replace('-wk', '-week')}. Edit phase`}
        onPress={onPhase}
      />
      {phase.parts.map((part) =>
        part.kind === 'training' ? (
          <Text
            key={part.weeks}
            style={[type.caption, styles.part, styles.weeks, { color: c.inkMuted }]}
          >
            {part.weeks} · {part.cycles}
          </Text>
        ) : (
          <Pressable
            key={part.id}
            accessibilityRole="button"
            accessibilityLabel={`Deload, ${part.weeks}. Edit deload`}
            onPress={() => onDeload(part.id)}
            style={[styles.item, styles.part]}
          >
            <Text style={[type.label, styles.grow, { color: c.plateGreen }]}>
              Deload · {part.weeks}
            </Text>
            <Icon name="forward" color={c.inkMuted} size={20} />
          </Pressable>
        ),
      )}
    </View>
  );
}

function DeloadRow({ deload, onPress }: { deload: BuilderDeloadView; onPress: () => void }) {
  return (
    <Row
      label="Deload"
      value={deload.weeks}
      spoken={`Deload, ${deload.weeks}. Edit deload`}
      onPress={onPress}
    />
  );
}

function Progression({
  phase,
  rulesOpen,
  onRule,
}: {
  phase: BuilderTrainingPhaseView;
  rulesOpen: boolean;
  onRule: (skillId: string | null) => void;
}) {
  const c = useColors();
  const type = useTypography();
  return (
    <Card title="Progression">
      <Row
        label="Suggested increase"
        value={phase.ruleText}
        spoken={`Suggested increase: ${phase.ruleText}${rulesOpen ? '. Change' : ''}`}
        onPress={rulesOpen ? () => onRule(null) : undefined}
      />
      {phase.lifts.map((l) => (
        <Row
          key={l.skillId}
          label={l.name}
          value={l.text}
          spoken={`${l.name}: ${l.text}${rulesOpen ? '. Change' : ''}`}
          onPress={rulesOpen ? () => onRule(l.skillId) : undefined}
        />
      ))}
      {phase.notes.map((note) => (
        <Text key={note} style={[type.body, { color: c.ink }]}>
          {note}
        </Text>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: spacing.screen, gap: spacing.cardGap, paddingBottom: spacing.xl },
  section: { gap: spacing.cardGap },
  card: { borderWidth: 1, borderRadius: radius.card, padding: spacing.card, gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  item: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignContent: 'center',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: touch.min,
  },
  part: { marginLeft: spacing.md },
  weeks: { paddingVertical: spacing.sm },
  grow: { flexGrow: 1, flexShrink: 1 },
});
