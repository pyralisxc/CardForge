"use client";

import { useCallback, useEffect, useState } from 'react';

import { readProjectPreferenceSafely, writeProjectPreference } from '@/features/project/client/persistence-preferences';

export const DESK_GUIDE_DISMISSED_KEY = 'cardforge-desk-guide-dismissed';

/**
 * A new person (no work on the Desk yet, guide never dismissed in this browser) sees the guide
 * automatically. Anyone can reopen it from the toolbar. An unreadable preference never opens it.
 */
export function useDeskGuide() {
  const [auto, setAuto] = useState(false);
  const [manual, setManual] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void readProjectPreferenceSafely<boolean>(DESK_GUIDE_DISMISSED_KEY).then((result) => {
      if (!cancelled && result.kind === 'missing') setAuto(true);
    });
    return () => { cancelled = true; };
  }, []);
  const close = useCallback(() => { setAuto(false); setManual(false); void writeProjectPreference(DESK_GUIDE_DISMISSED_KEY, true); }, []);
  const show = useCallback(() => setManual(true), []);
  return { auto, manual, close, show };
}
