export { GuideSurface } from './components/GuideSurface';
export { useGuide } from './hooks/useGuide';
export type { GuideController } from './hooks/useGuide';
export { GUIDES, GUIDE_STEPS } from './model/guideDefinition';
export type { GuideId, GuideStepId } from './model/guideDefinition';
export { guideChipLabel } from './model/guideProgress';
export { notifyGuideStep } from './lib/guideEvents';
export { useGuideZoneLink, GUIDE_OPEN_PARAM } from './hooks/useGuideZoneLink';
export { GuideStepRecorder } from './components/GuideStepRecorder';
