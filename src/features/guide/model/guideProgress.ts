import { DEFAULT_GUIDE_ID, GUIDE_IDS, GUIDE_STEP_IDS, getGuideStepIds, hasGuide, type GuideId, type GuideRoute, type GuideStepId } from './guideDefinition';

export type GuideStepStatus = 'done' | 'skipped';
/** pending: not asked yet. started: opted in. dismissed: declined the invitation (the rail chip still replays). */
export type GuideWelcome = 'pending' | 'started' | 'dismissed';

export interface GuideState {
  welcome: GuideWelcome;
  /** The guide the rail chip and panel show. */
  current: GuideId;
  steps: Partial<Record<GuideStepId, GuideStepStatus>>;
  /** How this person started: the deck, or their own content. Replay keeps it. */
  route: GuideRoute;
  /** Where Back to Quick Guide returns after Go deeper. One field in this record, not a second progress system. */
  returnTo: { guide: GuideId; step: GuideStepId } | null;
  /** Steps whose one-line definition has been shown, so it is explained once and never repeated on replay. */
  defined: GuideStepId[];
}

export const INITIAL_GUIDE_STATE: GuideState = { welcome: 'pending', current: DEFAULT_GUIDE_ID, steps: {}, defined: [], route: 'deck', returnTo: null };

const isStatus = (value: unknown): value is GuideStepStatus => value === 'done' || value === 'skipped';

/** Learning state only. Anything unreadable falls back to a fresh Guide, never to authored work. */
export const parseGuideState = (raw: unknown): GuideState => {
  if (typeof raw !== 'object' || raw === null) return INITIAL_GUIDE_STATE;
  const { welcome, current, steps, defined, route, returnTo } = raw as { welcome?: unknown; current?: unknown; steps?: unknown; defined?: unknown; route?: unknown; returnTo?: unknown };
  const back = typeof returnTo === 'object' && returnTo !== null ? returnTo as { guide?: unknown; step?: unknown } : null;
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
    route: route === 'own' ? 'own' : 'deck',
    returnTo: back && typeof back.guide === 'string' && hasGuide(back.guide) && (GUIDE_STEP_IDS as readonly unknown[]).includes(back.step) ? { guide: back.guide, step: back.step as GuideStepId } : null,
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

export const selectGuide = (state: GuideState, id: GuideId): GuideState => state.current === id ? state : { ...state, current: id, returnTo: null };
export const chooseRoute = (state: GuideState, route: GuideRoute): GuideState => state.route === route ? state : { ...state, route };
/** Go deeper: open another guide and remember the step to come back to. */
export const goDeeper = (state: GuideState, guide: GuideId, from: GuideStepId): GuideState => ({ ...state, returnTo: { guide: state.current, step: from }, current: guide });
/** Back to Quick Guide: return to the guide and step that Go deeper left. */
export const backFromDeeper = (state: GuideState): GuideState => state.returnTo ? { ...state, current: state.returnTo.guide, returnTo: null } : state;

const stepIdsOf = (state: GuideState, id: GuideId): readonly GuideStepId[] => getGuideStepIds(id, state.route);
export const doneCount = (state: GuideState, guide: GuideId = state.current): number => stepIdsOf(state, guide).filter((id) => state.steps[id] === 'done').length;
/** First step of the guide with no outcome yet, or null when every step is done or skipped. */
export const nextStepId = (state: GuideState, guide: GuideId = state.current): GuideStepId | null => stepIdsOf(state, guide).find((id) => !state.steps[id]) ?? null;
export const unfinishedStepIds = (state: GuideState, guide: GuideId = state.current): GuideStepId[] => stepIdsOf(state, guide).filter((id) => state.steps[id] !== 'done');
export const guideChipLabel = (state: GuideState): string => `Guide · ${doneCount(state)} of ${stepIdsOf(state, state.current).length}`;
/** "Back to Quick Guide, step 4 of 7": where Go deeper left, or null when there is nothing to return to. */
export const backLabel = (state: GuideState, guideTitle: (id: GuideId) => string): string | null => {
  if (!state.returnTo) return null;
  const ids = stepIdsOf(state, state.returnTo.guide);
  const position = ids.indexOf(state.returnTo.step) + 1;
  return `Back to ${guideTitle(state.returnTo.guide)}${position ? `, step ${position} of ${ids.length}` : ''}`;
};
