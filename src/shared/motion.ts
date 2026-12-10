/**
 * CardForge workspace motion language: one zoom in (going deeper), one zoom
 * out (folding back up a level) and one slide across (between sibling zones).
 * CSS reads the same values from the --cf-motion-* custom properties in
 * globals.css; keep both in step when tuning.
 */
export const MOTION_PREFERENCES = ['system', 'cinematic', 'snappy', 'reduced'] as const;
export type MotionPreference = typeof MOTION_PREFERENCES[number];
export type MotionProfileName = Exclude<MotionPreference, 'system'>;

export const isMotionPreference = (value: unknown): value is MotionPreference => (
  MOTION_PREFERENCES.some((preference) => preference === value)
);

export interface MotionSpring { stiffness: number; damping: number; mass: number }
export type CubicBezier = readonly [number, number, number, number];

export interface MotionProfile {
  name: MotionProfileName;
  /** No scale or travel: moves become short opacity fades and cameras jump. */
  reduced: boolean;
  zoomInMs: number;
  zoomOutMs: number;
  acrossMs: number;
  fadeMs: number;
  zoomInEase: CubicBezier;
  zoomOutEase: CubicBezier;
  zoomInSpring: MotionSpring;
  zoomOutSpring: MotionSpring;
}

export const ZOOM_IN_EASE: CubicBezier = [0.22, 1, 0.36, 1];
export const ZOOM_OUT_EASE: CubicBezier = [0.65, 0, 0.35, 1];

export const MOTION_PROFILES: Record<MotionProfileName, MotionProfile> = {
  cinematic: {
    name: 'cinematic', reduced: false,
    zoomInMs: 420, zoomOutMs: 320, acrossMs: 240, fadeMs: 160,
    zoomInEase: ZOOM_IN_EASE, zoomOutEase: ZOOM_OUT_EASE,
    zoomInSpring: { stiffness: 170, damping: 26, mass: 1 },
    zoomOutSpring: { stiffness: 230, damping: 30, mass: 1 },
  },
  snappy: {
    name: 'snappy', reduced: false,
    zoomInMs: 280, zoomOutMs: 220, acrossMs: 160, fadeMs: 120,
    zoomInEase: ZOOM_IN_EASE, zoomOutEase: ZOOM_OUT_EASE,
    zoomInSpring: { stiffness: 260, damping: 32, mass: 0.9 },
    zoomOutSpring: { stiffness: 340, damping: 36, mass: 0.9 },
  },
  reduced: {
    name: 'reduced', reduced: true,
    zoomInMs: 0, zoomOutMs: 0, acrossMs: 0, fadeMs: 120,
    zoomInEase: ZOOM_IN_EASE, zoomOutEase: ZOOM_OUT_EASE,
    zoomInSpring: { stiffness: 340, damping: 36, mass: 0.9 },
    zoomOutSpring: { stiffness: 340, damping: 36, mass: 0.9 },
  },
};

/** The attribute the workspace sets on <html> once the person's preference is known. */
export const MOTION_ROOT_ATTRIBUTE = 'data-cf-motion';
export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

export const resolveMotionProfileName = (preference: MotionPreference, systemReduced: boolean): MotionProfileName => (
  preference === 'system' ? (systemReduced ? 'reduced' : 'cinematic') : preference
);

const isProfileName = (value: unknown): value is MotionProfileName => (
  value === 'cinematic' || value === 'snappy' || value === 'reduced'
);

/** Synchronous read for animation loops; falls back to the system setting before the preference loads. */
export const readActiveMotionProfile = (): MotionProfile => {
  if (typeof document === 'undefined') return MOTION_PROFILES.cinematic;
  const stored = document.documentElement.getAttribute(MOTION_ROOT_ATTRIBUTE);
  if (isProfileName(stored)) return MOTION_PROFILES[stored];
  const systemReduced = typeof window !== 'undefined' && Boolean(window.matchMedia?.(REDUCED_MOTION_QUERY).matches);
  return MOTION_PROFILES[systemReduced ? 'reduced' : 'cinematic'];
};

/** CSS-equivalent cubic-bezier timing function for requestAnimationFrame loops. */
export const createCubicBezierEasing = ([x1, y1, x2, y2]: CubicBezier) => {
  const sample = (a: number, b: number, t: number) => ((1 - 3 * b + 3 * a) * t + (3 * b - 6 * a)) * t * t + 3 * a * t;
  const slope = (a: number, b: number, t: number) => 3 * (1 - 3 * b + 3 * a) * t * t + 2 * (3 * b - 6 * a) * t + 3 * a;
  return (progress: number): number => {
    if (progress <= 0) return 0;
    if (progress >= 1) return 1;
    let t = progress;
    for (let index = 0; index < 8; index += 1) {
      const error = sample(x1, x2, t) - progress;
      if (Math.abs(error) < 1e-5) break;
      const derivative = slope(x1, x2, t);
      if (Math.abs(derivative) < 1e-6) break;
      t -= error / derivative;
    }
    return sample(y1, y2, Math.min(1, Math.max(0, t)));
  };
};

/** Camera travel: zooming in uses the zoom-in timing, anything else folds back with zoom out. */
export const cameraTravel = (profile: MotionProfile, fromZoom: number, toZoom: number) => {
  const zoomingIn = toZoom > fromZoom + 1e-3;
  return {
    durationMs: zoomingIn ? profile.zoomInMs : profile.zoomOutMs,
    ease: createCubicBezierEasing(zoomingIn ? profile.zoomInEase : profile.zoomOutEase),
  };
};
