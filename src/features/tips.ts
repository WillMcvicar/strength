// Dismissing a one-time tip (FR-6.2, DESIGN §6.5 TipCard). Settings can show them all again.
import { useCallback } from 'react';

import { dismissTip } from '@/services/dismissTip';

import { useDb } from './database';
import { serviceContext } from './serviceContext';

export function useDismissTip(): (key: string) => Promise<void> {
  const db = useDb();
  return useCallback(
    async (key) => {
      await dismissTip(db, { key }, serviceContext());
    },
    [db],
  );
}
