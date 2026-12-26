// The colour palette for the current appearance (DESIGN §6.2). The Settings theme (FR-12.6) is
// applied to the whole app by src/features/theme.ts, so `useColorScheme` already follows it.
import { useColorScheme } from 'react-native';

import { colors, type ColorTokens } from './tokens';

export function useColors(): ColorTokens {
  return useColorScheme() === 'dark' ? colors.dark : colors.light;
}
