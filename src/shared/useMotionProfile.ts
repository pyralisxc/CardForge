"use client";

import { useSyncExternalStore } from 'react';

import { MOTION_PROFILES, MOTION_ROOT_ATTRIBUTE, REDUCED_MOTION_QUERY, readActiveMotionProfile, type MotionProfile } from './motion';

const subscribe = (listener: () => void) => {
  const observer = new MutationObserver(listener);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: [MOTION_ROOT_ATTRIBUTE] });
  const media = window.matchMedia?.(REDUCED_MOTION_QUERY);
  media?.addEventListener('change', listener);
  return () => {
    observer.disconnect();
    media?.removeEventListener('change', listener);
  };
};

const getServerSnapshot = (): MotionProfile => MOTION_PROFILES.cinematic;

/** The person's resolved motion profile (preference, else system reduced-motion setting). */
export function useMotionProfile(): MotionProfile {
  return useSyncExternalStore(subscribe, readActiveMotionProfile, getServerSnapshot);
}
