import { describe, expect, it } from 'vitest';

import {
  cameraTravel,
  createCubicBezierEasing,
  isMotionPreference,
  MOTION_PROFILES,
  resolveMotionProfileName,
} from '@/shared/motion';

describe('workspace motion preference', () => {
  it('follows the device setting only when the person chose System', () => {
    expect(resolveMotionProfileName('system', false)).toBe('cinematic');
    expect(resolveMotionProfileName('system', true)).toBe('reduced');
    expect(resolveMotionProfileName('snappy', true)).toBe('snappy');
    expect(resolveMotionProfileName('reduced', false)).toBe('reduced');
  });

  it('rejects unknown stored values', () => {
    expect(isMotionPreference('cinematic')).toBe(true);
    expect(isMotionPreference('slow')).toBe(false);
    expect(isMotionPreference(undefined)).toBe(false);
  });

  it('folds back faster than it zooms in, and reduced never travels', () => {
    for (const profile of [MOTION_PROFILES.cinematic, MOTION_PROFILES.snappy]) {
      expect(profile.zoomOutMs).toBeLessThan(profile.zoomInMs);
    }
    expect(MOTION_PROFILES.cinematic.zoomInMs).toBeGreaterThan(MOTION_PROFILES.snappy.zoomInMs);
    expect(MOTION_PROFILES.reduced).toMatchObject({ reduced: true, zoomInMs: 0, zoomOutMs: 0 });
  });

  it('picks camera timing by zoom direction', () => {
    expect(cameraTravel(MOTION_PROFILES.cinematic, 1, 2).durationMs).toBe(420);
    expect(cameraTravel(MOTION_PROFILES.cinematic, 2, 1).durationMs).toBe(320);
  });

  it('matches CSS cubic-bezier endpoints and stays monotonic', () => {
    const ease = createCubicBezierEasing([0.22, 1, 0.36, 1]);
    expect(ease(0)).toBe(0);
    expect(ease(1)).toBe(1);
    let previous = 0;
    for (let step = 1; step <= 20; step += 1) {
      const value = ease(step / 20);
      expect(value).toBeGreaterThanOrEqual(previous - 1e-6);
      previous = value;
    }
    expect(ease(0.5)).toBeGreaterThan(0.8);
  });
});
