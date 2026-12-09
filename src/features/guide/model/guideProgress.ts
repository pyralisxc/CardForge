import { GUIDE_STEPS, GUIDE_STEP_IDS, type GuideStepId } from './guideDefinition';

export type GuideStepStatus = 'done' | 'skipped';
/** pending: not asked yet. started: opted in. dismissed: declined the invitation (the rail chip still replays). */
export type GuideWelcome = 'pending' | 'started' | 'dismissed';

export interface GuideState {
  welcome: GuideWelcome;
  steps: Partial<Record<GuideStepId, GuideStepStatus>>;
}

export const INITIAL_GUIDE_STATE: GuideState = { welcome: 'pending', steps: {} };

const isStatus = (value: unknown): value is GuideStepStatus => value === 'done' || value === 'skipped';

/** Learning state only. Anything unreadable falls back to a fresh Guide, never to authored work. */
export const parseGuideState = (raw: unknown): GuideState => {
  if (typeof raw !== 'object' || raw === null) return INITIAL_GUIDE_STATE;
  const { welcome, steps } = raw as { welcome?: unknown; steps?: unknown };
  const parsedSteps: GuideState['steps'] = {};
  if (typeof steps === 'object' && steps !== null) {
    for (const id of GUIDE_STEP_IDS) {
      const status = (steps as Record<string, unknown>)[id];
      if (isStatus(status)) parsedSteps[id] = status;
    }
  }
  return {
    welcome: welcome === 'started' || welcome === 'dismissed' ? welcome : 'pending',
    steps: parsedSteps,
  };
};

export const startGuide = (state: GuideState): GuideState => ({ ...state, welcome: 'started' });
export const dismissWelcome = (state: GuideState): GuideState => ({ ...state, welcome: state.welcome === 'started' ? 'started' : 'dismissed' });
export const completeStep = (state: GuideState, id: GuideStepId): GuideState => state.steps[id] === 'done' ? state : { ...state, steps: { ...state.steps, [id]: 'done' } };
export const skipStep = (state: GuideState, id: GuideStepId): GuideState => state.steps[id] ? state : { ...state, steps: { ...state.steps, [id]: 'skipped' } };
export const reopenStep = (state: GuideState, id: GuideStepId): GuideState => {
  if (!state.steps[id]) return state;
  const { [id]: _removed, ...steps } = state.steps;
  return { ...state, steps };
};

export const doneCount = (state: GuideState): number => GUIDE_STEP_IDS.filter((id) => state.steps[id] === 'done').length;
/** First step with no outcome yet, or null when every step is done or skipped. */
export const nextStepId = (state: GuideState): GuideStepId | null => GUIDE_STEP_IDS.find((id) => !state.steps[id]) ?? null;
export const unfinishedStepIds = (state: GuideState): GuideStepId[] => GUIDE_STEP_IDS.filter((id) => state.steps[id] !== 'done');
export const guideChipLabel = (state: GuideState): string => `Guide · ${doneCount(state)} of ${GUIDE_STEPS.length}`;
