import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';

import { exportRawDatabase } from '@/features/backup';
import { DatabaseProvider, useOpenDatabase } from '@/features/database';
import { useDisclaimer } from '@/features/disclaimer';
import { useOpenAfterOnboarding } from '@/features/launch';
import { useOnboarding } from '@/features/onboarding';
import { useReconcile } from '@/features/reconcile';
import { ActiveWhileFocused } from '@/features/screenActivity';
import { useStoredTheme } from '@/features/theme';
import { Button } from '@/ui/components/Button';
import { fontSources } from '@/ui/fonts';
import { useColors } from '@/ui/theme';
import { spacing } from '@/ui/tokens';
import { FontsLoadedProvider, useTypography } from '@/ui/typography';

// DESIGN §4.6, §7.1: open, migrate and seed before any screen renders, and load the §6.3 fonts.
// Then the launch rules: the disclaimer until it is acknowledged (FR-5), then the tabs. A failure
// offers "Export raw database" (§4.6).
export default function RootLayout() {
  const database = useOpenDatabase();
  const [fontsLoaded, fontError] = useFonts(fontSources);

  if (database.status === 'opening' || (!fontsLoaded && !fontError)) return null;

  // Fonts that fail to load fall back to the system font; they never block the app.
  return (
    <FontsLoadedProvider value={fontsLoaded}>
      {database.status === 'failed' ? (
        <DatabaseFailed message={database.error.message} />
      ) : (
        <DatabaseProvider value={database.db}>
          <AppStack />
        </DatabaseProvider>
      )}
    </FontsLoadedProvider>
  );
}

/** §7.1 launch rules. Each screen exists only while its guard holds, so there is no way back. */
function AppStack() {
  const disclaimer = useDisclaimer();
  const onboarding = useOnboarding();
  // §2.5: on start, on return to the foreground and at midnight; before the first screen reads.
  useReconcile();
  // FR-12.6: the stored theme is applied before the first screen shows.
  const themed = useStoredTheme();
  // §7.15 step 5: what the user chose at the end of onboarding.
  useOpenAfterOnboarding();
  if (!themed || disclaimer.status === 'loading' || onboarding.status === 'loading') return null;
  if (disclaimer.status === 'failed') {
    return <DatabaseFailed message={disclaimer.error?.message ?? 'Unknown error'} />;
  }
  if (onboarding.status === 'failed') {
    return <DatabaseFailed message={onboarding.error?.message ?? 'Unknown error'} />;
  }
  const acknowledged = disclaimer.status === 'acknowledged';
  // Rule 3: onboarding follows the disclaimer and precedes the tabs (§7.15).
  const onboarded = onboarding.status === 'done';

  return (
    <Stack
      screenOptions={{ headerShown: false }}
      // Live reads pause on screens behind the top one (§4.7).
      screenLayout={({ children, navigation }) => (
        <ActiveWhileFocused navigation={navigation}>{children}</ActiveWhileFocused>
      )}
    >
      <Stack.Protected guard={!acknowledged}>
        <Stack.Screen name="disclaimer" options={{ gestureEnabled: false }} />
      </Stack.Protected>
      <Stack.Protected guard={acknowledged && !onboarded}>
        <Stack.Screen name="onboarding" options={{ gestureEnabled: false }} />
      </Stack.Protected>
      <Stack.Protected guard={acknowledged && onboarded}>
        <Stack.Screen name="(tabs)" />
        {/* Full-screen modals (§7.1). Leaving goes through the ✕ menu, not a swipe (§7.6). */}
        <Stack.Screen
          name="session/[id]"
          options={{ presentation: 'fullScreenModal', gestureEnabled: false }}
        />
        <Stack.Screen
          name="session/summary/[id]"
          options={{ presentation: 'fullScreenModal', gestureEnabled: false }}
        />
        {/* Workout detail is a sheet over Week and the plan overview (§7.3). */}
        <Stack.Screen name="workout/[id]" options={{ presentation: 'modal' }} />
      </Stack.Protected>
    </Stack>
  );
}

/** Blocking error: the app never deletes data to recover (DESIGN §4.6). */
function DatabaseFailed({ message }: { message: string }) {
  const c = useColors();
  const typography = useTypography();
  const [exporting, setExporting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const exportRaw = async () => {
    setExporting(true);
    const outcome = await exportRawDatabase();
    setProblem(outcome.ok ? null : outcome.message);
    setExporting(false);
  };
  return (
    <ScrollView style={{ backgroundColor: c.bg }} contentContainerStyle={styles.container}>
      <Text accessibilityRole="header" style={[typography.display, { color: c.ink }]}>
        Your data couldn’t be opened
      </Text>
      <Text accessibilityRole="alert" style={[typography.body, { color: c.ink }]}>
        Nothing has been deleted. Close the app and open it again. If this keeps happening, contact
        support with the details below.
      </Text>
      <Text selectable style={[typography.caption, { color: c.inkMuted }]}>
        {message}
      </Text>
      <Text style={[typography.body, { color: c.ink }]}>
        You can save a copy of the database file. It holds everything you’ve logged.
      </Text>
      <Button
        label="Export raw database"
        variant="secondary"
        disabled={exporting}
        onPress={() => void exportRaw()}
      />
      {problem && (
        <Text accessibilityRole="alert" style={[typography.body, { color: c.ink }]}>
          {problem}
        </Text>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: spacing.lg,
    gap: spacing.md,
  },
});
