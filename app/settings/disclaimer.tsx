import { ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BackHeader } from '@/ui/components/BackHeader';
import { DisclaimerText } from '@/ui/components/DisclaimerText';
import { useColors } from '@/ui/theme';
import { spacing } from '@/ui/tokens';

// Settings → About → Disclaimer (FR-5.3): the first-launch wording, readable at any time.
export default function DisclaimerReadScreen() {
  const c = useColors();
  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: c.bg }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <BackHeader title="Disclaimer" backLabel="Settings" />
        <DisclaimerText />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: spacing.screen, gap: spacing.cardGap },
});
