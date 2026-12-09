import { GUIDE_STEP_IDS, type GuideStepId } from '../model/guideDefinition';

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
