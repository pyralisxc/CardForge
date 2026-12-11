import { GUIDE_STEP_IDS, type GuideStepId } from '../model/guideDefinition';
import { isGuideTipId, type GuideTipId } from '../model/guideTips';

const GUIDE_STEP_EVENT = 'cardforge:guide-step';

/**
 * A native feature calls this after its own action truly finished (a Template saved, cards added).
 * The Guide listens wherever it is mounted; with no Guide mounted it is a harmless no-op, so
 * owners never depend on the Guide being present.
 */
export const notifyGuideStep = (id: GuideStepId): void => {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<GuideStepId>(GUIDE_STEP_EVENT, { detail: id }));
};

export const subscribeToGuideSteps = (listener: (id: GuideStepId) => void): (() => void) => {
  if (typeof window === 'undefined') return () => undefined;
  const handler = (event: Event) => {
    const id = (event as CustomEvent<unknown>).detail;
    if (typeof id === 'string' && (GUIDE_STEP_IDS as readonly string[]).includes(id)) listener(id as GuideStepId);
  };
  window.addEventListener(GUIDE_STEP_EVENT, handler);
  return () => window.removeEventListener(GUIDE_STEP_EVENT, handler);
};

const GUIDE_USE_EVENT = 'cardforge:guide-use';

/**
 * A control a tip points at was used (a card moved with the keys, a filter set). The tip is then never
 * needed, so it is retired without being shown. Same contract as notifyGuideStep: a no-op with no Guide mounted.
 */
export const notifyGuideUse = (id: GuideTipId): void => {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<GuideTipId>(GUIDE_USE_EVENT, { detail: id }));
};

export const subscribeToGuideUse = (listener: (id: GuideTipId) => void): (() => void) => {
  if (typeof window === 'undefined') return () => undefined;
  const handler = (event: Event) => {
    const id = (event as CustomEvent<unknown>).detail;
    if (isGuideTipId(id)) listener(id);
  };
  window.addEventListener(GUIDE_USE_EVENT, handler);
  return () => window.removeEventListener(GUIDE_USE_EVENT, handler);
};
