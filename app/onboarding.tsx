import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { Unit } from '@/core';
import { useCreatePlan } from '@/features/builderActions';
import { useOnboarding } from '@/features/onboarding';
import { BottomBar } from '@/ui/components/BottomBar';
import { Button } from '@/ui/components/Button';
import { useColors } from '@/ui/theme';
import { radius, spacing, touch } from '@/ui/tokens';
import { useTypography } from '@/ui/typography';

const UNITS: { value: Unit; label: string; hint: string }[] = [
  { value: 'kg', label: 'Kilograms', hint: 'kg' },
  { value: 'lb', label: 'Pounds', hint: 'lb' },
];

// Onboarding (DESIGN §7.15 steps 3–5, FR-12.1, FR-7.8): units, then where the data lives, then
// what to do first. The disclaimer (step 1) is its own screen; the restore offer is v1.1.
export default function OnboardingScreen() {
  const c = useColors();
  const type = useTypography();
  const { status, complete, saving } = useOnboarding();

  const [step, setStep] = useState(0);
  const [unit, setUnit] = useState<Unit>('kg');
  const [failed, setFailed] = useState(false);
  const [going, setGoing] = useState<'/plans' | '/' | `/plan/${string}/builder` | null>(null);
  const { create } = useCreatePlan();
  const draft = useRef<string | null>(null);

  // Onboarding closes before navigating, so the stack can't land back here (§7.1 rule 3). The
  // destination is only mounted once that guard flips, which happens on the live read after the
  // write, so navigating straight after `complete()` would be dropped.
  useEffect(() => {
    if (going !== null && status === 'done') router.replace(going);
  }, [going, status]);

  const finish = async (go: '/plans' | '/' | 'build') => {
    setFailed(false);
    // "Build a plan" (FR-2.4) starts a draft and opens it in the builder. The draft comes first:
    // completing onboarding flips the route guard, which can close this screen before a write
    // started after it returns. A retry after a failed save reuses it.
    if (go === 'build' && draft.current === null) draft.current = await create();
    if (go === 'build' && draft.current === null) return setFailed(true);
    if (!(await complete(unit))) return setFailed(true);
    setGoing(go === 'build' ? `/plan/${draft.current}/builder` : go);
  };

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: c.bg }]}>
      <ScrollView contentContainerStyle={styles.content}>
        {step === 0 && (
          <View style={styles.section}>
            <Text accessibilityRole="header" style={[type.display, { color: c.ink }]}>
              Which weights do you use?
            </Text>
            <Text style={[type.body, { color: c.inkMuted }]}>
              You can change this later in Settings.
            </Text>
            {UNITS.map((option) => (
              <Pressable
                key={option.value}
                accessibilityRole="radio"
                accessibilityState={{
                  selected: unit === option.value,
                  checked: unit === option.value,
                }}
                accessibilityLabel={option.label}
                onPress={() => setUnit(option.value)}
                style={[
                  styles.choice,
                  {
                    backgroundColor: unit === option.value ? c.plateBlue : c.surface,
                    borderColor: unit === option.value ? c.plateBlue : c.line,
                  },
                ]}
              >
                <Text style={[type.title, { color: unit === option.value ? c.onPlate : c.ink }]}>
                  {option.label}
                </Text>
                <Text
                  style={[type.label, { color: unit === option.value ? c.onPlate : c.inkMuted }]}
                >
                  {option.hint}
                </Text>
              </Pressable>
            ))}
          </View>
        )}

        {step === 1 && (
          <View style={styles.section}>
            <Text accessibilityRole="header" style={[type.display, { color: c.ink }]}>
              Your data stays on this phone
            </Text>
            <Text style={[type.body, { color: c.ink }]}>
              There&apos;s no account and no server. Nothing you log leaves your device.
            </Text>
            <Text style={[type.body, { color: c.ink }]}>
              That also means it&apos;s yours to keep safe: leave your phone&apos;s backups on, or
              export your data from Settings now and then.
            </Text>
          </View>
        )}

        {step === 2 && (
          <View style={styles.section}>
            <Text accessibilityRole="header" style={[type.display, { color: c.ink }]}>
              Get started
            </Text>
            <Text style={[type.body, { color: c.inkMuted }]}>
              Start from a ready-made plan, build your own, or come back to it later.
            </Text>
            {failed && (
              <Text accessibilityRole="alert" style={[type.body, { color: c.plateRedText }]}>
                That didn&apos;t save. Try again.
              </Text>
            )}
          </View>
        )}
      </ScrollView>

      <BottomBar>
        {step < 2 ? (
          <Button label="Next" onPress={() => setStep(step + 1)} />
        ) : (
          <>
            <Button label="Pick a plan" disabled={saving} onPress={() => void finish('/plans')} />
            <Button
              label="Build a plan"
              variant="secondary"
              disabled={saving}
              onPress={() => void finish('build')}
            />
            <Button
              label="Skip for now"
              variant="ghost"
              disabled={saving}
              onPress={() => void finish('/')}
            />
          </>
        )}
        {step > 0 && <Button label="Back" variant="ghost" onPress={() => setStep(step - 1)} />}
      </BottomBar>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: spacing.screen, gap: spacing.cardGap },
  section: { gap: spacing.cardGap },
  choice: {
    borderWidth: 1,
    borderRadius: radius.card,
    padding: spacing.card,
    minHeight: touch.min,
    gap: spacing.xs,
  },
});
