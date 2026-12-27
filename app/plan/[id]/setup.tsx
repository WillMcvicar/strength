import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { addDays, toDisplay, toKg, type LocalDate, type Unit } from '@/core';
import { useRecordEstimate } from '@/features/estimateOneRm';
import {
  trainingMaxKg,
  usePlanSetup,
  useStartPlan,
  type PlanSetupView,
} from '@/features/planSetup';
import { BackHeader } from '@/ui/components/BackHeader';
import { Button } from '@/ui/components/Button';
import { ConfirmSheet } from '@/ui/components/ConfirmSheet';
import { DateStepper } from '@/ui/components/DateStepper';
import { EstimateSheet } from '@/ui/components/EstimateSheet';
import { InfoTip } from '@/ui/components/InfoTip';
import { NumberField } from '@/ui/components/NumberField';
import { StepBar } from '@/ui/components/StepBar';
import { StepProgress } from '@/ui/components/StepProgress';
import { WeekdayPicker } from '@/ui/components/WeekdayPicker';
import { spokenDay } from '@/ui/format';
import { useColors } from '@/ui/theme';
import { radius, spacing, touch } from '@/ui/tokens';
import { useTypography } from '@/ui/typography';

const STEPS = ['Start date', 'Training days', 'Your 1RMs'] as const;

// Plan setup (FR-2.3, FR-3.3, DESIGN §7.5): start date, training days and 1RMs, then "Start
// plan". Starting one while another runs ends that one, after a ConfirmSheet that offers its
// pending review first (§7.5, FR-4.15).
export default function PlanSetupScreen() {
  const c = useColors();
  const type = useTypography();
  const { id } = useLocalSearchParams<{ id: string }>();
  const view = usePlanSetup(id);

  if (view.status === 'loading') return null;
  if (view.status === 'failed' || view.setup === null) {
    return (
      <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: c.bg }]}>
        <Text accessibilityRole="alert" style={[type.body, styles.padded, { color: c.ink }]}>
          {view.status === 'failed'
            ? 'Couldn’t load this plan. Close the app and open it again.'
            : 'This plan isn’t waiting to be set up.'}
        </Text>
      </SafeAreaView>
    );
  }
  return <Setup setup={view.setup} />;
}

function Setup({ setup }: { setup: PlanSetupView }) {
  const c = useColors();
  const type = useTypography();
  const { start, busy } = useStartPlan();
  const [confirming, setConfirming] = useState(false);

  const [step, setStep] = useState(0);
  const [startDate, setStartDate] = useState<LocalDate>(setup.defaultStartDate);
  // Only the days changed here: the rest follow the plan, which the builder may change meanwhile.
  const [pins, setPins] = useState<Record<string, number>>({});
  // Held as typed text in the display unit; converted to kg only on the way to the service.
  // The pre-fill is trimmed for display, so converting it back would not give the stored kg
  // exactly. An untouched field therefore submits the stored value itself, or C-13 would see a
  // change the user never made and write a spurious `plan_setup` row.
  const prefilled = useMemo(
    () =>
      Object.fromEntries(
        setup.skills.map((s) => [
          s.skillId,
          s.oneRmKg === null ? '' : String(round(toDisplay(s.oneRmKg, setup.unit))),
        ]),
      ),
    [setup.skills, setup.unit],
  );
  const [oneRms, setOneRms] = useState<Record<string, string>>(prefilled);
  const [error, setError] = useState<string | null>(null);

  const phaseCount = new Set(setup.slots.map((s) => s.phaseId)).size;
  const endDate = addDays(startDate, setup.totalWeeks * 7 - 1);
  // Two workouts clash only inside one phase's cycle week: a later phase has its own "Week A".
  const clash = useMemo(() => {
    const seen = new Map<string, number[]>();
    for (const slot of setup.slots) {
      const week = `${slot.phaseId}:${slot.cycleWeekIndex}`;
      seen.set(week, [...(seen.get(week) ?? []), pins[slot.id] ?? slot.weekday]);
    }
    return [...seen.values()].some((days) => new Set(days).size !== days.length);
  }, [pins, setup.slots]);

  // A lift the builder added since this screen opened starts from its pre-fill.
  const typed = (skillId: string) => oneRms[skillId] ?? prefilled[skillId] ?? '';
  const missing = setup.skills.find((s) => !isPositive(typed(s.skillId)));

  const onStart = async (endCurrent: boolean) => {
    setError(null);
    setConfirming(false);
    const reason = await start({
      endCurrent,
      planId: setup.planId,
      startDate,
      // A day removed in the builder has no slot left to pin.
      weekdayPins: Object.fromEntries(
        Object.entries(pins).filter(([id]) => setup.slots.some((s) => s.id === id)),
      ),
      oneRms: Object.fromEntries(
        setup.skills.map((s) => [
          s.skillId,
          s.oneRmKg !== null && typed(s.skillId) === prefilled[s.skillId]
            ? s.oneRmKg
            : toKg(Number(typed(s.skillId)), setup.unit),
        ]),
      ),
    });
    if (reason === null) {
      // Back past the template or builder, so swiping back from Today can't return to setup.
      router.dismissTo('/');
      return;
    }
    setError(
      reason === 'plan_already_current'
        ? `${setup.activePlanName ?? 'Another plan'} is still running.`
        : reason === 'session_in_progress'
          ? 'Finish or discard the workout in progress first.'
          : 'That didn’t work. Check the dates and 1RMs and try again.',
    );
  };
  const active = setup.activePlanName;
  const reviewId = setup.activePlanReviewId;

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: c.bg }]}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        <BackHeader
          title={setup.planName}
          onBack={step > 0 ? () => setStep(step - 1) : undefined}
          backLabel={step > 0 ? 'Previous step' : 'Back'}
          action={
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Edit ${setup.planName} in the plan builder`}
              onPress={() => router.push(`/plan/${setup.planId}/builder?from=setup`)}
              style={styles.edit}
            >
              <Text style={[type.label, { color: c.plateBlue }]}>Edit plan</Text>
            </Pressable>
          }
        />
        <StepProgress step={step} total={STEPS.length} name={STEPS[step]} />

        {step === 0 && (
          <View style={styles.section}>
            <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.line }]}>
              <DateStepper
                label="Start date"
                value={startDate}
                onChange={setStartDate}
                min={setup.today}
              />
            </View>
            <Text style={[type.body, { color: c.inkMuted }]}>
              Ends {spokenDay(endDate)} · {setup.totalWeeks} weeks
            </Text>
            {startDate === setup.defaultStartDate && (
              <Text style={[type.label, { color: c.inkMuted }]}>
                Plan weeks line up with calendar weeks.
              </Text>
            )}
          </View>
        )}

        {step === 1 && (
          <View style={styles.section}>
            {setup.slots.map((slot, i) => (
              <View key={slot.id} style={styles.field}>
                {phaseCount > 1 && setup.slots[i - 1]?.phaseId !== slot.phaseId && (
                  <Text
                    accessibilityRole="header"
                    style={[type.title, i > 0 && styles.phase, { color: c.ink }]}
                  >
                    {slot.phaseName}
                  </Text>
                )}
                <Text style={[type.body, { color: c.ink }]}>{slot.label}</Text>
                <WeekdayPicker
                  label={phaseCount > 1 ? `${slot.phaseName}, ${slot.label}` : slot.label}
                  value={pins[slot.id] ?? slot.weekday}
                  weekStart={setup.weekStart}
                  onChange={(weekday) => setPins((p) => ({ ...p, [slot.id]: weekday }))}
                />
              </View>
            ))}
            {clash && <Notice message="Two workouts share a day. You can still continue." />}
            <Text style={[type.label, { color: c.inkMuted }]}>
              Tip: leave a day between full-body sessions.
            </Text>
          </View>
        )}

        {step === 2 && (
          <View style={styles.section}>
            {setup.skills.map((skill) => (
              <OneRmRow
                key={skill.skillId}
                planId={setup.planId}
                skillId={skill.skillId}
                name={skill.name}
                unit={setup.unit}
                increment={setup.increment}
                tmPercent={setup.tmPercent}
                value={typed(skill.skillId)}
                onChange={(value) => setOneRms((v) => ({ ...v, [skill.skillId]: value }))}
              />
            ))}
            {/* FR-3.3b, FR-3.8, D-45: a lifter at home can't test, so say a guess is safe. */}
            <Text style={[type.body, { color: c.inkMuted }]}>
              Not sure? A cautious guess is fine. You can change it until you log your first
              workout, and at each cycle review.
            </Text>
            {setup.activePlanName !== null && (
              <Notice
                message={`${setup.activePlanName} is still running. Only one plan can be active at a time, so starting this one ends it.`}
              />
            )}
            {error !== null && <Notice message={error} alert />}
          </View>
        )}
      </ScrollView>

      <StepBar
        next={
          step < STEPS.length - 1
            ? { label: 'Next', onPress: () => setStep(step + 1) }
            : {
                label: missing ? `Add a 1RM for ${missing.name}` : 'Start plan',
                disabled: missing !== undefined || busy,
                onPress: () => (active === null ? void onStart(false) : setConfirming(true)),
              }
        }
        back={step > 0 ? { label: 'Back', onPress: () => setStep(step - 1) } : undefined}
      />
      {/* §7.5: the running plan's pending review is offered before it is discarded (D-24). */}
      <ConfirmSheet
        visible={confirming && active !== null}
        title={`Start ${setup.planName}?`}
        message={`Starting this plan will end ${active ?? ''}. Your history and PRs are kept.${
          reviewId ? ' Its pending review will be discarded unless you do it first.' : ''
        }`}
        confirmLabel={reviewId ? 'Review now' : `End ${active ?? ''} and start`}
        destructive={reviewId === null}
        alternative={
          reviewId
            ? {
                label: 'End without reviewing',
                destructive: true,
                onPress: () => void onStart(true),
              }
            : undefined
        }
        onConfirm={() => {
          if (!reviewId) return void onStart(true);
          setConfirming(false);
          router.push(`/review/${reviewId}`);
        }}
        onCancel={() => setConfirming(false)}
      />
    </SafeAreaView>
  );
}

/** A short warning with no action of its own, so not a Banner (DESIGN §6.5). */
function Notice({ message, alert = false }: { message: string; alert?: boolean }) {
  const c = useColors();
  const type = useTypography();
  return (
    <View style={[styles.notice, { borderColor: c.line, backgroundColor: c.surfaceSunk }]}>
      <Text
        accessibilityRole={alert ? 'alert' : undefined}
        style={[type.body, { color: alert ? c.plateRedText : c.ink }]}
      >
        {alert ? 'Can\u2019t start yet: ' : 'Heads up: '}
        {message}
      </Text>
    </View>
  );
}

function OneRmRow({
  planId,
  skillId,
  name,
  unit,
  increment,
  tmPercent,
  value,
  onChange,
}: {
  planId: string;
  skillId: string;
  name: string;
  unit: Unit;
  increment: number;
  tmPercent: number;
  value: string;
  onChange: (value: string) => void;
}) {
  const c = useColors();
  const type = useTypography();
  const { record } = useRecordEstimate();
  const [estimating, setEstimating] = useState(false);
  const tm = isPositive(value) ? trainingMaxKg(toKg(Number(value), unit), tmPercent) : null;
  return (
    <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.line }]}>
      <View style={styles.row}>
        <Text style={[type.title, styles.grow, { color: c.ink }]}>{name}</Text>
        <InfoTip term="one_rm" />
      </View>
      <NumberField
        label={`${name} one rep max in ${unit}`}
        value={value}
        onChange={onChange}
        suffix={unit}
        placeholder="0"
      />
      <View style={styles.row}>
        <Text style={[type.label, styles.grow, { color: c.inkMuted }]}>
          {tm === null
            ? 'Enter your best single, or an estimate.'
            : `→ TM ${round(toDisplay(tm, unit))} ${unit} (${Math.round(tmPercent * 100)}%)`}
        </Text>
        <InfoTip term="tm" />
      </View>
      <Button
        label="Don’t know it? Estimate it for me"
        variant="ghost"
        onPress={() => setEstimating(true)}
      />
      <EstimateSheet
        visible={estimating}
        skillName={name}
        unit={unit}
        increment={increment}
        onClose={() => setEstimating(false)}
        onUse={(oneRmKg, set) => {
          onChange(String(round(toDisplay(oneRmKg, unit))));
          // FR-3.3a step 5: the confirmed value is written to 1RM history as `setup_estimate`, and
          // the test set is saved as a session of its own.
          void record({ planId, skillId, oneRmKg, set });
        }}
      />
    </View>
  );
}

const isPositive = (value: string | undefined) => value !== undefined && Number(value) > 0;

/**
 * At most 2 dp, so an lb user sees "242.51", not "242.508488" (FR-3.6). The field is for editing,
 * so what the user leaves in it is what gets stored; the trim is far below any load increment.
 */
const round = (value: number) => Number(value.toFixed(2));

const styles = StyleSheet.create({
  screen: { flex: 1 },
  padded: { padding: spacing.screen },
  content: { padding: spacing.screen, gap: spacing.cardGap },
  section: { gap: spacing.cardGap },
  field: { gap: spacing.sm },
  phase: { marginTop: spacing.md },
  edit: { minWidth: touch.min, minHeight: touch.min, justifyContent: 'center' },
  card: { borderWidth: 1, borderRadius: radius.card, padding: spacing.card, gap: spacing.sm },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  notice: { borderWidth: 1, borderRadius: radius.card, padding: spacing.card },
  grow: { flexGrow: 1, flexShrink: 1 },
});
