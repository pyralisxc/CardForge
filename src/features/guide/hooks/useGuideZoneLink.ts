"use client";

import { useRouter } from 'next/navigation';

import { useGuide } from './useGuide';
import { guideChipCompactLabel, guideChipLabel } from '../model/guideProgress';

export const GUIDE_OPEN_PARAM = 'guide';

/**
 * Guide progress for zones that do not host the checklist (Library, Profile): the same chip label,
 * steps finished in that zone keep recording, and `open` sends people to the Desk to read the Guide.
 */
export function useGuideZoneLink(scope: string) {
  const router = useRouter();
  const guide = useGuide({ scope, canInvite: false });
  return { label: guideChipLabel(guide.state), compactLabel: guideChipCompactLabel(guide.state), open: () => router.push(`/account?${GUIDE_OPEN_PARAM}=1`) };
}
