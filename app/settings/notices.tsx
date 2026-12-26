import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { NOTICES } from '@/features/notices';
import { BackHeader } from '@/ui/components/BackHeader';
import { useColors } from '@/ui/theme';
import { spacing } from '@/ui/tokens';
import { useTypography } from '@/ui/typography';

// Settings → About → Open-source notices (DESIGN §7.14, NFR-13). Reads offline.
export default function NoticesScreen() {
  const c = useColors();
  const type = useTypography();
  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: c.bg }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <BackHeader title="Open-source notices" backLabel="Settings" />
        <Text style={[type.body, { color: c.ink }]}>
          Workout Planner is built with this open-source software.
        </Text>
        {NOTICES.map((n) => (
          <View key={n.name} accessible style={styles.notice}>
            <Text style={[type.body, { color: c.ink }]}>{n.name}</Text>
            <Text style={[type.caption, { color: c.inkMuted }]}>{n.licence}</Text>
            <Text style={[type.caption, { color: c.inkMuted }]}>{n.source}</Text>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: spacing.screen, gap: spacing.cardGap },
  notice: { gap: spacing.xs },
});
