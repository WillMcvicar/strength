// "Estimate it for me" (FR-3.3a, DESIGN §7.5): a full-screen modal in four steps — safety and
// warm-up, choose a load, log the set, then the result to use or edit. The maths and the bounds
// are in src/core (§3.5); this screen only collects and shows.
import { useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { toDisplay, toKg, type Unit } from '@/core';
import { useEstimate, type EstimateInput } from '@/features/estimateOneRm';

import { useColors } from '../theme';
import { spacing } from '../tokens';
import { useTypography } from '../typography';
import { ChipGrid } from './ChipGrid';
import { IconButton } from './IconButton';
import { NumberField } from './NumberField';
import { StepBar } from './StepBar';
import { StepProgress } from './StepProgress';

/** At most 2 dp, so an lb user sees "259.04", not "259.0392…" (FR-3.6). */
const trim = (value: number) => Number(value.toFixed(2));

interface Option {
  value: number;
  label: string;
  /** What a screen reader says, when it differs from the label. */
  spoken?: string;
}

const plain = (value: number): Option => ({ value, label: String(value) });

// D-45: the pickers also offer the answers the §3.5 bounds reject, so a set that went too well
// gets the guidance ("use a heavier load") instead of a forced, wrong answer. 6 and 6.5 stand
// for "6 or more" and "under 7"; core rejects both.
const REPS: readonly Option[] = [
  ...[1, 2, 3, 4, 5].map(plain),
  { value: 6, label: '6+', spoken: '6 or more' },
];
const RPES: readonly Option[] = [
  { value: 6.5, label: 'Under 7' },
  ...[7, 7.5, 8, 8.5, 9, 9.5, 10].map(plain),
];

/** Back from steps 2 to 4. The guidance can say to try another weight, so step 3 leads there. */
const BACK_LABELS = ['Back', 'Change the weight', 'Back to the set'] as const;

export interface EstimateSheetProps {
  visible: boolean;
  skillName: string;
  unit: Unit;
  increment: number;
  onClose: () => void;
  /** The confirmed 1RM and the test set, in stored kilograms (DESIGN §3.1). */
  onUse: (oneRmKg: number, set: EstimateInput) => void;
}

export function EstimateSheet({
  visible,
  skillName,
  unit,
  increment,
  onClose,
  onUse,
}: EstimateSheetProps) {
  const c = useColors();
  const type = useTypography();
  const [step, setStep] = useState(0);
  const [load, setLoad] = useState('');
  const [reps, setReps] = useState<number | null>(null);
  const [rpe, setRpe] = useState<number | null>(null);
  // FR-3.3a step 4: the estimate is shown for the user to confirm *or edit*, so the result is a
  // field, not a label. It is seeded from the estimate when the result step opens.
  const [confirmed, setConfirmed] = useState('');

  // The user types in their display unit; the maths is in kg, and kg is what leaves here.
  const estimate = useEstimate(
    {
      loadKg: load === '' ? undefined : toKg(Number(load), unit),
      reps: reps ?? undefined,
      rpe: rpe ?? undefined,
    },
    unit,
    increment,
  );

  const close = () => {
    setStep(0);
    setLoad('');
    setReps(null);
    setRpe(null);
    setConfirmed('');
    onClose();
  };

  const openResult = () => {
    setConfirmed(estimate.oneRmKg === null ? '' : String(trim(toDisplay(estimate.oneRmKg, unit))));
    setStep(3);
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={close} transparent={false}>
      <SafeAreaView
        edges={['top']}
        accessibilityViewIsModal
        style={[styles.screen, { backgroundColor: c.bg }]}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
        >
          <View style={styles.header}>
            <Text accessibilityRole="header" style={[type.display, styles.grow, { color: c.ink }]}>
              Estimate your {skillName.toLowerCase()} 1RM
            </Text>
            <IconButton icon="close" label="Close the estimate" onPress={close} />
          </View>
          <StepProgress step={step} total={4} />

          {step === 0 && (
            <View style={styles.section}>
              <Text style={[type.body, { color: c.ink }]}>
                You’ll do one hard set to work out your one-rep max. Stop if anything hurts.
              </Text>
              <Text style={[type.body, { color: c.ink }]}>
                Warm up first: a few light sets, adding weight each time, until the bar feels ready
                to move fast. Rest a couple of minutes before the test set.
              </Text>
            </View>
          )}

          {step === 1 && (
            <View style={styles.section}>
              <Text style={[type.body, { color: c.ink }]}>
                Pick a weight you can lift for 3 to 5 reps with good form — hard, but not a grinder.
              </Text>
              <NumberField
                label={`Test set weight in ${unit}`}
                value={load}
                onChange={setLoad}
                suffix={unit}
                placeholder="0"
              />
            </View>
          )}

          {step === 2 && (
            <View style={styles.section}>
              <Text style={[type.body, { color: c.ink }]}>
                Do the set, then tell us how it went.
              </Text>
              <Choice label="Reps you completed" options={REPS} value={reps} onChange={setReps} />
              <Choice label="How hard it felt (RPE)" options={RPES} value={rpe} onChange={setRpe} />
              {estimate.message !== null && (
                <Text accessibilityRole="alert" style={[type.body, { color: c.plateRedText }]}>
                  {estimate.message}
                </Text>
              )}
            </View>
          )}

          {step === 3 && (
            <View style={styles.section}>
              <Text accessibilityRole="header" style={[type.title, { color: c.ink }]}>
                Estimated 1RM:{' '}
                {estimate.oneRmKg === null ? '—' : trim(toDisplay(estimate.oneRmKg, unit))} {unit}
              </Text>
              <Text style={[type.body, { color: c.inkMuted }]}>
                It’s an estimate, not a test. Use it, or change it here.
              </Text>
              <NumberField
                label={`Your 1RM in ${unit}`}
                value={confirmed}
                onChange={setConfirmed}
                suffix={unit}
              />
            </View>
          )}
        </ScrollView>

        <StepBar
          next={
            step < 3
              ? {
                  label: 'Next',
                  disabled:
                    (step === 1 && !(Number(load) > 0)) ||
                    (step === 2 && estimate.oneRmKg === null),
                  onPress: () => (step === 2 ? openResult() : setStep(step + 1)),
                }
              : {
                  label: 'Use this',
                  disabled: !(Number(confirmed) > 0) || reps === null || rpe === null,
                  onPress: () => {
                    if (reps === null || rpe === null) return;
                    onUse(toKg(Number(confirmed), unit), {
                      loadKg: toKg(Number(load), unit),
                      reps,
                      rpe,
                    });
                    close();
                  },
                }
          }
          back={
            step === 0
              ? { label: 'Cancel', onPress: close }
              : { label: BACK_LABELS[step - 1]!, onPress: () => setStep(step - 1) }
          }
        />
      </SafeAreaView>
    </Modal>
  );
}

function Choice({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly Option[];
  value: number | null;
  onChange: (value: number) => void;
}) {
  const c = useColors();
  const type = useTypography();
  return (
    <View style={styles.section}>
      <Text style={[type.label, { color: c.ink }]}>{label}</Text>
      <ChipGrid
        label={label}
        chips={options.map((option) => ({
          key: String(option.value),
          label: option.label,
          spoken: option.spoken ?? option.label,
          checked: option.value === value,
          onPress: () => onChange(option.value),
        }))}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: spacing.screen, gap: spacing.cardGap },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  grow: { flex: 1 },
  section: { gap: spacing.sm },
});
