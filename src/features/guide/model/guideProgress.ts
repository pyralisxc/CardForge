import { DEFAULT_GUIDE_ID, GUIDE_IDS, GUIDE_STEP_IDS, getGuide, type GuideId, type GuideStepId } from './guideDefinition';

export type GuideStepStatus = 'done' | 'skipped';
/** pending: not asked yet. started: opted in. dismissed: declined the invitation (the rail chip still replays). */
export type GuideWelcome = 'pending' | 'started' | 'dismissed';

export interface GuideState {
  welcome: GuideWelcome;
  /** The guide the rail chip and panel show. */
  current: GuideId;
  steps: Partial<Record<GuideStepId, GuideStepStatus>>;
  /** Steps whose one-line definition has been shown, so it is explained once and never repeated on replay. */
  defined: GuideStepId[];
}

export const INITIAL_GUIDE_STATE: GuideState = { welcome: 'pending', current: DEFAULT_GUIDE_ID, steps: {}, defined: [] };

const isStatus = (value: unknown): value is GuideStepStatus => value === 'done' || value === 'skipped';

/** Learning state only. Anything unreadable falls back to a fresh Guide, never to authored work. */
export const parseGuideState = (raw: unknown): GuideState => {
  if (typeof raw !== 'object' || raw === null) return INITIAL_GUIDE_STATE;
  const { welcome, current, steps, defined } = raw as { welcome?: unknown; current?: unknown; steps?: unknown; defined?: unknown };
  const parsedSteps: GuideState['steps'] = {};
  if (typeof steps === 'object' && steps !== null) {
    for (const id of GUIDE_STEP_IDS) {
      const status = (steps as Record<string, unknown>)[id];
      if (isStatus(status)) parsedSteps[id] = status;
    }
  }
  return {
    welcome: welcome === 'started' || welcome === 'dismissed' ? welcome : 'pending',
    current: (GUIDE_IDS as readonly unknown[]).includes(current) ? current as GuideId : DEFAULT_GUIDE_ID,
    steps: parsedSteps,
    defined: Array.isArray(defined) ? GUIDE_STEP_IDS.filter((id) => defined.includes(id)) : [],
  };
};

export const startGuide = (state: GuideState): GuideState => ({ ...state, welcome: 'started' });
export const dismissWelcome = (state: GuideState): GuideState => ({ ...state, welcome: state.welcome === 'started' ? 'started' : 'dismissed' });
const withDefined = (state: GuideState, id: GuideStepId): GuideStepId[] => state.defined.includes(id) ? state.defined : [...state.defined, id];
export const completeStep = (state: GuideState, id: GuideStepId): GuideState => state.steps[id] === 'done' ? state : { ...state, steps: { ...state.steps, [id]: 'done' }, defined: withDefined(state, id) };
export const skipStep = (state: GuideState, id: GuideStepId): GuideState => state.steps[id] ? state : { ...state, steps: { ...state.steps, [id]: 'skipped' }, defined: withDefined(state, id) };
export const reopenStep = (state: GuideState, id: GuideStepId): GuideState => {
  if (!state.steps[id]) return state;
  const { [id]: _removed, ...steps } = state.steps;
  return { ...state, steps };
};

export const selectGuide = (state: GuideState, id: GuideId): GuideState => state.current === id ? state : { ...state, current: id };
const stepIdsOf = (id: GuideId): readonly GuideStepId[] => getGuide(id).stepIds;
export const doneCount = (state: GuideState, guide: GuideId = state.current): number => stepIdsOf(guide).filter((id) => state.steps[id] === 'done').length;
/** First step of the guide with no outcome yet, or null when every step is done or skipped. */
export const nextStepId = (state: GuideState, guide: GuideId = state.current): GuideStepId | null => stepIdsOf(guide).find((id) => !state.steps[id]) ?? null;
export const unfinishedStepIds = (state: GuideState, guide: GuideId = state.current): GuideStepId[] => stepIdsOf(guide).filter((id) => state.steps[id] !== 'done');
export const guideChipLabel = (state: GuideState): string => `Guide · ${doneCount(state)} of ${stepIdsOf(state.current).length}`;
