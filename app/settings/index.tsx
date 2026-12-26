import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Linking, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  DEFAULT_REMINDER_TIME,
  REST_MAX_SEC,
  REST_MIN_SEC,
  REST_STEP_SEC,
  shiftTime,
  type Settings,
  type SettingsValues,
  type Unit,
} from '@/core';
import {
  appVersion,
  useExport,
  useImport,
  type Outcome,
  type PickedBackup,
} from '@/features/backup';
import { SOURCE_CODE_URL } from '@/features/notices';
import { useSettings, useSettingsActions } from '@/features/settings';
import { BackHeader } from '@/ui/components/BackHeader';
import { Button } from '@/ui/components/Button';
import { Checkbox } from '@/ui/components/Checkbox';
import { Choices } from '@/ui/components/Choices';
import { ConfirmSheet } from '@/ui/components/ConfirmSheet';
import { InfoTip } from '@/ui/components/InfoTip';
import { LinkRow } from '@/ui/components/LinkRow';
import { NumberSheet } from '@/ui/components/NumberSheet';
import { Stepper } from '@/ui/components/Stepper';
import { backupSummaryText, formatClock, formatDate, localDayOf } from '@/ui/format';
import { useColors } from '@/ui/theme';
import { radius, spacing } from '@/ui/tokens';
import { useTypography } from '@/ui/typography';

// Settings (FR-12, DESIGN §7.14, D-50): Units, Workout, Notifications, Appearance, Help, Data and
// About. Each change saves as it is made. A problem shows under the group it came from.
type Group = 'units' | 'workout' | 'notifications' | 'appearance' | 'help' | 'data' | 'about';
type Note = { group: Group; text: string; problem: boolean } | null;
type ReadyBackup = Extract<PickedBackup, { status: 'ready' }>;

export default function SettingsScreen() {
  const c = useColors();
  const type = useTypography();
  const view = useSettings();
  if (view.status === 'loading') return null;
  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: c.bg }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <BackHeader title="Settings" />
        {view.status === 'failed' ? (
          <Text accessibilityRole="alert" style={[type.body, { color: c.ink }]}>
            Couldn’t load your settings. Go back and try again.
          </Text>
        ) : (
          <SettingsGroups settings={view.data} />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function SettingsGroups({ settings: s }: { settings: Settings }) {
  const c = useColors();
  const type = useTypography();
  const actions = useSettingsActions();
  const { exportData, exporting } = useExport();
  const backups = useImport();
  const [note, setNote] = useState<Note>(null);
  const [increment, setIncrement] = useState<Unit | null>(null);
  const [picked, setPicked] = useState<ReadyBackup | null>(null);

  /** Shows a failure under its group, or `done` when there is something worth saying. */
  const report = (group: Group, outcome: Outcome | null, done?: string) => {
    if (!outcome) return;
    if (!outcome.ok) setNote({ group, text: outcome.message, problem: true });
    else setNote(done ? { group, text: done, problem: false } : null);
  };
  const save = async (group: Group, values: SettingsValues) =>
    report(group, await actions.save(values));

  const pick = async () => {
    setNote(null);
    const result = await backups.pick();
    if (result?.status === 'failed')
      setNote({ group: 'data', text: result.message, problem: true });
    if (result?.status === 'ready') setPicked(result);
  };
  const confirmImport = async () => {
    if (!picked) return;
    const { backup } = picked;
    setPicked(null);
    report('data', await backups.importData(backup), 'Your backup has been imported.');
  };

  const noteFor = (group: Group) =>
    note?.group === group && (
      <Text
        accessibilityRole="alert"
        style={[type.body, { color: note.problem ? c.plateRedText : c.ink }]}
      >
        {note.text}
      </Text>
    );
  const time = s.reminderTime ?? DEFAULT_REMINDER_TIME;
  const moveReminder = (minutes: number) =>
    void save('notifications', { reminderTime: shiftTime(time, minutes) });
  const busy = exporting || backups.importing;

  return (
    <>
      <Section title="Units">
        <Choices
          label="Units"
          options={[
            { value: 'kg', label: 'Kilograms (kg)' },
            { value: 'lb', label: 'Pounds (lb)' },
          ]}
          value={s.unit}
          onChange={(unit) => void save('units', { unit })}
        />
        <View style={styles.labelRow}>
          <Text style={[type.body, styles.grow, { color: c.inkMuted }]}>
            Default load increments, for exercises without their own.
          </Text>
          <InfoTip term="load_increment" />
        </View>
        <LinkRow
          label="Increment in kg"
          value={`${s.weightIncrementKg} kg`}
          onPress={() => setIncrement('kg')}
        />
        <LinkRow
          label="Increment in lb"
          value={`${s.weightIncrementLb} lb`}
          onPress={() => setIncrement('lb')}
        />
        {noteFor('units')}
      </Section>

      <Section title="Workout">
        <Stepper
          label="Default rest"
          value={formatClock(s.defaultRestSec)}
          canDecrease={s.defaultRestSec > REST_MIN_SEC}
          canIncrease={s.defaultRestSec < REST_MAX_SEC}
          onDecrease={() =>
            void save('workout', {
              defaultRestSec: Math.max(REST_MIN_SEC, s.defaultRestSec - REST_STEP_SEC),
            })
          }
          onIncrease={() =>
            void save('workout', {
              defaultRestSec: Math.min(REST_MAX_SEC, s.defaultRestSec + REST_STEP_SEC),
            })
          }
        />
        <Checkbox
          label="Keep the screen on during a workout"
          checked={s.keepAwake}
          onChange={(keepAwake) => void save('workout', { keepAwake })}
        />
        <Text style={[type.body, { color: c.ink }]}>Week starts on</Text>
        <Choices
          label="Week starts on"
          options={[
            { value: 1, label: 'Monday' },
            { value: 0, label: 'Sunday' },
          ]}
          value={s.weekStart}
          onChange={(weekStart) => void save('workout', { weekStart: weekStart === 0 ? 0 : 1 })}
        />
        {noteFor('workout')}
      </Section>

      <Section title="Notifications">
        <Checkbox
          label="Remind me on workout days"
          checked={s.reminderEnabled}
          onChange={async (on) =>
            report('notifications', await actions.setReminder(on, s.reminderTime))
          }
        />
        {s.reminderEnabled && (
          <>
            <Text style={[type.body, { color: c.inkMuted }]}>Reminder at {time}</Text>
            <Stepper
              label="Hour"
              value={time.slice(0, 2)}
              onDecrease={() => moveReminder(-60)}
              onIncrease={() => moveReminder(60)}
            />
            <Stepper
              label="Minutes"
              value={time.slice(3)}
              onDecrease={() => moveReminder(-5)}
              onIncrease={() => moveReminder(5)}
            />
          </>
        )}
        <Checkbox
          label="Alert me when rest is over"
          checked={s.restTimerAlerts}
          onChange={(restTimerAlerts) => void save('notifications', { restTimerAlerts })}
        />
        {noteFor('notifications')}
      </Section>

      <Section title="Appearance">
        <Choices
          label="Theme"
          options={[
            { value: 'system', label: 'Match phone' },
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
          ]}
          value={s.theme}
          onChange={(theme) => void save('appearance', { theme })}
        />
        {noteFor('appearance')}
      </Section>

      <Section title="Help">
        <Checkbox
          label="Show tips"
          checked={s.tipsEnabled}
          onChange={(tipsEnabled) => void save('help', { tipsEnabled })}
        />
        <Button
          label="Show all tips again"
          variant="secondary"
          onPress={async () =>
            report('help', await actions.resetTips(), 'You’ll see each tip once more.')
          }
        />
        {noteFor('help')}
      </Section>

      <Section title="Data">
        <Text style={[type.body, { color: c.ink }]}>
          {s.lastExportAt
            ? `Last export: ${formatDate(localDayOf(s.lastExportAt))}`
            : 'You haven’t exported your data yet.'}
        </Text>
        <Text style={[type.body, { color: c.inkMuted }]}>
          {Platform.OS === 'ios'
            ? 'Your phone’s iCloud backup should include this app’s data, if it’s turned on.'
            : 'Your phone’s Google backup should include this app’s data, if it’s turned on.'}
        </Text>
        <Button
          label="Export data"
          disabled={busy}
          onPress={async () => report('data', await exportData())}
        />
        <Button
          label="Import data"
          variant="secondary"
          disabled={busy}
          onPress={() => void pick()}
        />
        {backups.sharePrevious && (
          <>
            <Text style={[type.body, { color: c.inkMuted }]}>
              The data you had before your last import is saved on this phone.
            </Text>
            <Button
              label="Share backup from before import"
              variant="secondary"
              disabled={busy}
              onPress={async () => report('data', await backups.sharePrevious!())}
            />
          </>
        )}
        {noteFor('data')}
      </Section>

      <Section title="About">
        <Text style={[type.body, { color: c.ink }]}>Workout Planner {appVersion()}</Text>
        <Text style={[type.body, { color: c.inkMuted }]}>
          Free and open source, under the MIT licence. No accounts and no tracking.
        </Text>
        <LinkRow label="Disclaimer" onPress={() => router.push('/settings/disclaimer')} />
        <LinkRow label="Open-source notices" onPress={() => router.push('/settings/notices')} />
        <LinkRow
          label="Source code on GitHub"
          onPress={() =>
            void Linking.openURL(SOURCE_CODE_URL).catch(() =>
              setNote({ group: 'about', text: `Couldn’t open ${SOURCE_CODE_URL}`, problem: true }),
            )
          }
        />
        {noteFor('about')}
      </Section>

      <NumberSheet
        visible={increment !== null}
        title={`Default increment in ${increment ?? 'kg'}`}
        value={increment === 'lb' ? s.weightIncrementLb : s.weightIncrementKg}
        suffix={increment ?? 'kg'}
        step={increment === 'lb' ? 1 : 0.5}
        onDone={(value) => {
          const unit = increment;
          setIncrement(null);
          // An empty entry is refused like any other bad value (0).
          void save(
            'units',
            unit === 'lb' ? { weightIncrementLb: value ?? 0 } : { weightIncrementKg: value ?? 0 },
          );
        }}
        onClose={() => setIncrement(null)}
      />
      <ConfirmSheet
        visible={picked !== null}
        title="Replace all your data?"
        message={
          picked
            ? `This backup has ${backupSummaryText(picked.summary)}. It replaces everything in the app now. Your current data is backed up on this phone first.`
            : ''
        }
        confirmLabel="Replace my data"
        destructive
        onConfirm={() => void confirmImport()}
        onCancel={() => setPicked(null)}
      />
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const c = useColors();
  const type = useTypography();
  return (
    <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.line }]}>
      <Text accessibilityRole="header" style={[type.title, { color: c.ink }]}>
        {title}
      </Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: spacing.screen, gap: spacing.cardGap },
  card: { borderWidth: 1, borderRadius: radius.card, padding: spacing.card, gap: spacing.sm },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  grow: { flexGrow: 1, flexShrink: 1 },
});
