import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  canBeMainLift,
  logsLoad,
  otherMuscles,
  SKILL_NAME_MAX,
  type SkillDraft,
} from '@/core/skills';
import type { Equipment, MuscleGroup, TrackingType, Unit } from '@/core/types';
import {
  useNewSkillDefaults,
  useSkillActions,
  useSkillEditor,
  type SkillEditorView,
} from '@/features/skillEditor';
import {
  CONVENTION_LABEL,
  EQUIPMENT,
  EQUIPMENT_LABEL,
  MUSCLE_GROUPS,
  MUSCLE_LABEL,
  TRACKING_LABEL,
  TRACKING_TYPES,
} from '@/features/skillLabels';
import { BackHeader } from '@/ui/components/BackHeader';
import { BottomBar } from '@/ui/components/BottomBar';
import { Button } from '@/ui/components/Button';
import { Checkbox } from '@/ui/components/Checkbox';
import { Choices } from '@/ui/components/Choices';
import { InfoTip } from '@/ui/components/InfoTip';
import { MultiChoices } from '@/ui/components/MultiChoices';
import { NumberField } from '@/ui/components/NumberField';
import { useColors } from '@/ui/theme';
import { radius, spacing, touch } from '@/ui/tokens';
import { useTypography } from '@/ui/typography';

// Skill editor (FR-1.3, FR-1.6, FR-1.9, FR-1.10, DESIGN §7.13, D-16, D-49). A custom skill
// edits every field; its tracking type and load convention lock once it is logged, or while a
// draft or running plan uses it, with the reason shown. A built-in skill edits only its
// increments. Archive hides a skill from pickers; history and plans keep it (FR-1.5).
export default function SkillEditorScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return id === 'new' ? <NewSkill /> : <ExistingSkill skillId={id} />;
}

function NewSkill() {
  const view = useNewSkillDefaults();
  if (view.status === 'loading') return null;
  if (view.status === 'failed') return <Problem title="New exercise" />;
  return (
    <Editor
      title="New exercise"
      start={BLANK}
      unit={view.defaults.unit}
      defaultIncrement={view.defaults.defaultIncrement}
    />
  );
}

function ExistingSkill({ skillId }: { skillId: string }) {
  const view = useSkillEditor(skillId);
  if (view.status === 'loading') return null;
  if (view.status === 'failed' || !view.editor) return <Problem title="Exercise" />;
  return (
    <Editor
      key={view.editor.skillId}
      title={view.editor.draft.name}
      start={view.editor.draft}
      editor={view.editor}
      unit={view.editor.unit}
      defaultIncrement={view.editor.defaultIncrement}
    />
  );
}

function Problem({ title }: { title: string }) {
  const c = useColors();
  const type = useTypography();
  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: c.bg }]}>
      <View style={styles.content}>
        <BackHeader title={title} />
        <Text accessibilityRole="alert" style={[type.body, { color: c.ink }]}>
          This exercise isn’t available.
        </Text>
      </View>
    </SafeAreaView>
  );
}

/** The form: a new skill has no muscle or equipment until the user picks them. */
interface Form extends Omit<
  SkillDraft,
  'muscleGroup' | 'equipment' | 'loadIncrementKg' | 'loadIncrementLb'
> {
  muscleGroup: MuscleGroup | null;
  equipment: Equipment | null;
  incrementKg: string;
  incrementLb: string;
}

const BLANK: Omit<Form, 'incrementKg' | 'incrementLb'> &
  Pick<SkillDraft, 'loadIncrementKg' | 'loadIncrementLb'> = {
  name: '',
  muscleGroup: null,
  secondaryMuscles: [],
  equipment: null,
  trackingType: 'weight_reps',
  loadConvention: 'total',
  isUnilateral: false,
  isMainLift: false,
  loadIncrementKg: null,
  loadIncrementLb: null,
};

const text = (n: number | null) => (n === null ? '' : String(n));
/** An empty field uses the default; anything else is checked by the service. */
const parse = (s: string): number | null => (s.trim() === '' ? null : Number(s.replace(',', '.')));

function Editor({
  title,
  start,
  editor,
  unit,
  defaultIncrement,
}: {
  title: string;
  start: typeof BLANK;
  editor?: SkillEditorView;
  unit: Unit;
  defaultIncrement: { kg: number; lb: number };
}) {
  const c = useColors();
  const type = useTypography();
  const actions = useSkillActions();
  const [form, setForm] = useState<Form>({
    ...start,
    incrementKg: text(start.loadIncrementKg),
    incrementLb: text(start.loadIncrementLb),
  });
  const [error, setError] = useState<string | null>(null);
  const builtIn = editor !== undefined && !editor.custom;
  const locked = (field: keyof SkillDraft) => editor?.locked[field] !== undefined;
  const loaded = logsLoad(form.trackingType);
  const canBeMain = canBeMainLift(form);
  // Set at once, unlike `busy`, so a double tap can't save twice and go back two screens.
  const saving = useRef(false);

  const set = (patch: Partial<Form>) => {
    setError(null);
    setForm((f) => {
      const next = { ...f, ...patch };
      return {
        ...next,
        secondaryMuscles: otherMuscles(next.secondaryMuscles, next.muscleGroup),
        isMainLift: next.isMainLift && canBeMainLift(next),
      };
    });
  };

  const missing = form.muscleGroup === null || form.equipment === null;
  const save = async () => {
    if (form.muscleGroup === null || form.equipment === null || saving.current) return;
    saving.current = true;
    const draft: SkillDraft = {
      name: form.name,
      muscleGroup: form.muscleGroup,
      secondaryMuscles: form.secondaryMuscles,
      equipment: form.equipment,
      trackingType: form.trackingType,
      loadConvention: form.loadConvention,
      isUnilateral: form.isUnilateral,
      isMainLift: form.isMainLift,
      loadIncrementKg: parse(form.incrementKg),
      loadIncrementLb: parse(form.incrementLb),
    };
    const outcome = editor
      ? await actions.save(editor.skillId, draft)
      : await actions.create(draft);
    if (outcome.ok) router.back();
    else {
      saving.current = false;
      setError(outcome.message);
    }
  };

  const archive = async () => {
    if (!editor) return;
    const outcome = await actions.archive(editor.skillId, !editor.archived);
    if (!outcome.ok) setError(outcome.message);
  };

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: c.bg }]}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <BackHeader title={title} />
        {editor?.archived && (
          <Text style={[type.body, { color: c.inkMuted }]}>
            Archived: hidden from pickers. History and plans keep it.
          </Text>
        )}
        {builtIn ? (
          <BuiltInSummary editor={editor} />
        ) : (
          <>
            <Field label="Name">
              <TextInput
                accessibilityLabel="Name"
                placeholder="e.g. Landmine press"
                placeholderTextColor={c.inkMuted}
                value={form.name}
                onChangeText={(name) => set({ name })}
                maxLength={SKILL_NAME_MAX}
                style={[
                  type.body,
                  styles.input,
                  { color: c.ink, backgroundColor: c.surfaceSunk, borderColor: c.line },
                ]}
              />
            </Field>
            <Field label="Primary muscle">
              <Choices<MuscleGroup | ''>
                label="Primary muscle"
                options={MUSCLE_GROUPS.map((m) => ({ value: m, label: MUSCLE_LABEL[m] }))}
                value={form.muscleGroup ?? ''}
                onChange={(m) => m !== '' && set({ muscleGroup: m })}
              />
            </Field>
            <Field label="Secondary muscles">
              <MultiChoices<MuscleGroup>
                label="Secondary muscles"
                options={otherMuscles(MUSCLE_GROUPS, form.muscleGroup).map((m) => ({
                  value: m,
                  label: MUSCLE_LABEL[m],
                }))}
                values={form.secondaryMuscles}
                onChange={(secondaryMuscles) => set({ secondaryMuscles })}
              />
            </Field>
            <Field label="Equipment">
              <Choices<Equipment | ''>
                label="Equipment"
                options={EQUIPMENT.map((e) => ({ value: e, label: EQUIPMENT_LABEL[e] }))}
                value={form.equipment ?? ''}
                onChange={(e) => e !== '' && set({ equipment: e })}
              />
            </Field>
            <Field label="Tracking" note={editor?.trackingNote ?? null}>
              <Choices<TrackingType>
                label="Tracking"
                options={TRACKING_TYPES.map((t) => ({ value: t, label: TRACKING_LABEL[t] }))}
                value={form.trackingType}
                onChange={(trackingType) => set({ trackingType })}
                disabled={locked('trackingType')}
              />
            </Field>
            {loaded && (
              <Field label="Load is entered" term="per_side">
                <Choices
                  label="Load is entered"
                  options={(['total', 'per_side'] as const).map((v) => ({
                    value: v,
                    label: CONVENTION_LABEL[v],
                  }))}
                  value={form.loadConvention}
                  onChange={(loadConvention) => set({ loadConvention })}
                  disabled={locked('loadConvention')}
                />
              </Field>
            )}
            <Checkbox
              label="Unilateral (one side at a time)"
              checked={form.isUnilateral}
              onChange={(isUnilateral) => set({ isUnilateral })}
              term="unilateral"
            />
            <Checkbox
              label="Main lift"
              checked={form.isMainLift}
              onChange={(isMainLift) => set({ isMainLift })}
              term="main_lift"
              disabled={!canBeMain}
            />
            {!canBeMain && (
              <Text style={[type.caption, { color: c.inkMuted }]}>
                Only weight and reps exercises with the load entered in total can be main lifts.
              </Text>
            )}
          </>
        )}
        {(builtIn || loaded) && (
          <Field label="Load increments" term="load_increment">
            <View style={styles.pair}>
              <View style={styles.grow}>
                <NumberField
                  label="Load increment in kg"
                  value={form.incrementKg}
                  onChange={(incrementKg) => set({ incrementKg })}
                  suffix="kg"
                  placeholder={`Default ${defaultIncrement.kg}`}
                />
              </View>
              <View style={styles.grow}>
                <NumberField
                  label="Load increment in lb"
                  value={form.incrementLb}
                  onChange={(incrementLb) => set({ incrementLb })}
                  suffix="lb"
                  placeholder={`Default ${defaultIncrement.lb}`}
                />
              </View>
            </View>
            <Text style={[type.caption, { color: c.inkMuted }]}>
              Leave empty to use the default from Settings. You train in {unit}.
            </Text>
          </Field>
        )}
        {error && (
          <Text accessibilityRole="alert" style={[type.body, { color: c.plateRedText }]}>
            {error}
          </Text>
        )}
        {editor && (
          <View style={styles.actions}>
            {editor.logged && (
              <Button
                label="View PRs and history"
                variant="ghost"
                onPress={() => router.push(`/skill/${editor.skillId}`)}
              />
            )}
            <Button
              label={editor.archived ? 'Unarchive' : 'Archive'}
              variant="secondary"
              disabled={actions.busy}
              onPress={() => void archive()}
            />
          </View>
        )}
      </ScrollView>
      <BottomBar>
        {!editor && missing && (
          <Text style={[type.caption, { color: c.inkMuted }]}>
            Pick a primary muscle and equipment.
          </Text>
        )}
        <Button
          label={editor ? 'Save' : 'Create exercise'}
          disabled={actions.busy || missing}
          onPress={() => void save()}
        />
      </BottomBar>
    </SafeAreaView>
  );
}

function BuiltInSummary({ editor }: { editor: SkillEditorView }) {
  const c = useColors();
  const type = useTypography();
  const d = editor.draft;
  const lines = [
    `${MUSCLE_LABEL[d.muscleGroup]} · ${EQUIPMENT_LABEL[d.equipment]}`,
    d.secondaryMuscles.length > 0
      ? `Also works: ${d.secondaryMuscles.map((m) => MUSCLE_LABEL[m]).join(', ')}`
      : null,
    logsLoad(d.trackingType)
      ? `${TRACKING_LABEL[d.trackingType]}, load entered ${CONVENTION_LABEL[d.loadConvention].toLowerCase()}`
      : TRACKING_LABEL[d.trackingType],
    [d.isUnilateral ? 'Unilateral' : null, d.isMainLift ? 'Main lift' : null]
      .filter(Boolean)
      .join(' · ') || null,
  ].filter((l): l is string => l !== null);
  return (
    <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.line }]}>
      <Text style={[type.body, { color: c.inkMuted }]}>{editor.builtInNote}</Text>
      {lines.map((line) => (
        <Text key={line} style={[type.body, { color: c.ink }]}>
          {line}
        </Text>
      ))}
    </View>
  );
}

function Field({
  label,
  note = null,
  term,
  children,
}: {
  label: string;
  note?: string | null;
  term?: 'per_side' | 'load_increment';
  children: ReactNode;
}) {
  const c = useColors();
  const type = useTypography();
  return (
    <View style={styles.field}>
      <View style={styles.label}>
        <Text style={[type.label, { color: c.inkMuted }]}>{label}</Text>
        {term && <InfoTip term={term} />}
      </View>
      {children}
      {note && <Text style={[type.caption, { color: c.inkMuted }]}>{note}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: spacing.screen, gap: spacing.cardGap, paddingBottom: spacing.xl },
  card: { borderWidth: 1, borderRadius: radius.card, padding: spacing.card, gap: spacing.xs },
  field: { gap: spacing.xs },
  label: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  input: {
    minHeight: touch.min,
    borderWidth: 1,
    borderRadius: radius.button,
    paddingHorizontal: spacing.md,
  },
  pair: { flexDirection: 'row', gap: spacing.sm },
  grow: { flexGrow: 1, flexBasis: 0 },
  actions: { gap: spacing.sm },
});
