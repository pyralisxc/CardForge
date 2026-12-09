"use client";

import { useGuide } from '../hooks/useGuide';

/**
 * Records Guide steps finished on surfaces that do not host the Guide (the Roadmap page).
 * Renders nothing; the Guide itself is read from the Desk, Library, or Profile.
 */
export function GuideStepRecorder({ scope }: { scope: string }) {
  useGuide({ scope, canInvite: false });
  return null;
}
