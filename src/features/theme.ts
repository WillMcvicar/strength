// The Settings theme (FR-12.6): applied to the whole app, native sheets and keyboards included, so
// `useColorScheme` follows it. "System" hands the choice back to the phone.
import { useLayoutEffect } from 'react';
import { Appearance } from 'react-native';

import type { Settings } from '@/core';
import { repositories } from '@/data/repositories';

import { useLiveQuery } from './useLiveQuery';

export function applyTheme(theme: Settings['theme']): void {
  Appearance.setColorScheme(theme === 'system' ? 'unspecified' : theme);
}

/** False until the stored theme is applied, so the first screen never flashes the wrong colours. */
export function useStoredTheme(): boolean {
  const theme = useLiveQuery(async (db) => (await repositories(db).settings.get()).theme, []);
  const chosen = theme.status === 'ready' ? theme.data : null;
  useLayoutEffect(() => {
    if (chosen) applyTheme(chosen);
  }, [chosen]);
  return theme.status !== 'loading';
}
