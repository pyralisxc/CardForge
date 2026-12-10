"use client";

import { useEffect } from 'react';

import { MOTION_ROOT_ATTRIBUTE, REDUCED_MOTION_QUERY, resolveMotionProfileName } from '@/shared/motion';
import { useEditorPreferences } from '../hooks/useEditorPreferences';

/** Publishes the person's motion preference on <html> so CSS tokens and animation code share one switch. */
export function MotionPreferenceBridge() {
  const { motionPreference = 'system' } = useEditorPreferences();
  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia?.(REDUCED_MOTION_QUERY);
    const apply = () => root.setAttribute(MOTION_ROOT_ATTRIBUTE, resolveMotionProfileName(motionPreference, Boolean(media?.matches)));
    apply();
    media?.addEventListener('change', apply);
    return () => {
      media?.removeEventListener('change', apply);
      root.removeAttribute(MOTION_ROOT_ATTRIBUTE);
    };
  }, [motionPreference]);
  return null;
}
