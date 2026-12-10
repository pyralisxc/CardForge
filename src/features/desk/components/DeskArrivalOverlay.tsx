"use client";

import { useEffect, useState } from 'react';

import { EnvironmentArrivalSkeleton } from '@/features/app-shell/client/environment';
import { readActiveMotionProfile } from '@/shared/motion';
import type { DeskArrivalPhase } from '../model/deskArrival';
import styles from './Desk.module.css';

/**
 * Continues the route fallback's shell-shaped frame, then folds away: the
 * frame fades out while Sets are placed (a small chip remains), and the chip
 * fades once the Desk is ready. Nothing is removed mid-frame.
 */
export function DeskArrivalOverlay({ phase }: { phase: DeskArrivalPhase }) {
  const ready = phase === 'ready';
  const [mounted, setMounted] = useState(!ready);
  useEffect(() => {
    if (!ready) { setMounted(true); return; }
    const motion = readActiveMotionProfile();
    const timer = window.setTimeout(() => setMounted(false), Math.max(motion.zoomOutMs, motion.fadeMs) + 40);
    return () => window.clearTimeout(timer);
  }, [ready]);
  if (!mounted) return null;
  return (
    <div
      className={styles.environmentArrival}
      data-desk-arrival={ready ? 'leaving' : phase}
      role={ready ? undefined : 'status'}
      aria-live={ready ? undefined : 'polite'}
      aria-label={ready ? undefined : 'Preparing CardForge Desk'}
      aria-hidden={ready || undefined}
    >
      <div className={styles.environmentArrivalFrame}>
        <EnvironmentArrivalSkeleton label="Opening your Desk" detail="Gathering your work and workspace settings." />
      </div>
      <span className={styles.environmentArrivalChip}>Arranging your Desk</span>
    </div>
  );
}
