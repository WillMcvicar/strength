import { Tabs } from 'expo-router';
import { useWindowDimensions, type ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActiveWhileFocused } from '@/features/screenActivity';

import { Icon, type IconName } from '@/ui/components/Icon';
import { useColors } from '@/ui/theme';
import { useTypography } from '@/ui/typography';

const icon = (name: IconName) =>
  function TabIcon({ color }: { color: ColorValue }) {
    return <Icon name={name} color={String(color)} size={24} />;
  };

// The five tabs (DESIGN §7.1), each an icon over its label.
export default function TabsLayout() {
  const c = useColors();
  const type = useTypography();
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: c.plateBlue,
        tabBarInactiveTintColor: c.inkMuted,
        tabBarStyle: {
          backgroundColor: c.surface,
          borderTopColor: c.line,
          // The icon, its label at the user's text size, and the space round them.
          height: 40 + 20 * fontScale + insets.bottom,
        },
        tabBarLabelStyle: { fontFamily: type.label.fontFamily, fontSize: 12, lineHeight: 16 },
        tabBarLabelPosition: 'below-icon',
        sceneStyle: { backgroundColor: c.bg },
      }}
      // Tabs stay mounted; only the one in front keeps its live reads running (§4.7).
      screenLayout={({ children, navigation }) => (
        <ActiveWhileFocused navigation={navigation}>{children}</ActiveWhileFocused>
      )}
    >
      <Tabs.Screen name="index" options={{ title: 'Today', tabBarIcon: icon('dumbbell') }} />
      <Tabs.Screen name="week" options={{ title: 'Week', tabBarIcon: icon('calendar') }} />
      <Tabs.Screen name="plans" options={{ title: 'Plans', tabBarIcon: icon('plan') }} />
      <Tabs.Screen name="progress" options={{ title: 'Progress', tabBarIcon: icon('progress') }} />
      <Tabs.Screen name="more" options={{ title: 'More', tabBarIcon: icon('menu') }} />
    </Tabs>
  );
}
