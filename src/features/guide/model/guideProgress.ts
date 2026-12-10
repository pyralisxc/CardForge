import { DEFAULT_GUIDE_ID, GUIDE_IDS, GUIDE_STEP_IDS, getGuideStepIds, hasGuide, type GuideId, type GuideStepId } from './guideDefinition';

export type GuideStepStatus = 'done' | 'skipped';
/** pending: not asked yet. started: opted in. dismissed: declined the invitation (the rail chip still replays). */
export type GuideWelcome = 'pending' | 'started' | 'dismissed';

export interface GuideState {
  welcome: GuideWelcome;
  /** The guide the rail chip and panel show. */
  current: GuideId;
  steps: Partial<Record<GuideStepId, GuideStepStatus>>;
  /** Where Back to Quick Guide returns after Go deeper. One field in this record, not a second progress system. */
  returnTo: { guide: GuideId; step: GuideStepId } | null;
  /** The panel was open when the person last left it, so the Guide comes back the way it was left. */
  open: boolean;
  /** When this record last changed (ms). The newer of the device copy and the account copy wins. */
  updatedAt: number;
}

export const INITIAL_GUIDE_STATE: GuideState = { welcome: 'pending', current: DEFAULT_GUIDE_ID, steps: {}, returnTo: null, open: false, updatedAt: 0 };

const isStatus = (value: unknown): value is GuideStepStatus => value === 'done' || value === 'skipped';

/** Learning state only. Anything unreadable falls back to a fresh Guide, never to authored work. */
export const parseGuideState = (raw: unknown): GuideState => {
  if (typeof raw !== 'object' || raw === null) return INITIAL_GUIDE_STATE;
  const { welcome, current, steps, returnTo, open, updatedAt } = raw as { welcome?: unknown; current?: unknown; steps?: unknown; returnTo?: unknown; open?: unknown; updatedAt?: unknown };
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
    returnTo: back && typeof back.guide === 'string' && hasGuide(back.guide) && (GUIDE_STEP_IDS as readonly unknown[]).includes(back.step) ? { guide: back.guide, step: back.step as GuideStepId } : null,
    open: open === true,
    updatedAt: typeof updatedAt === 'number' && Number.isFinite(updatedAt) ? updatedAt : 0,
  };
};

export const startGuide = (state: GuideState): GuideState => ({ ...state, welcome: 'started', open: true });
/** Open or minimize the panel. Opening counts as taking part, so Done lines show from then on. */
export const setGuideOpen = (state: GuideState, open: boolean): GuideState =>
  state.open === open && (!open || state.welcome === 'started') ? state : { ...state, open, welcome: open ? 'started' : state.welcome };
export const dismissWelcome = (state: GuideState): GuideState => ({ ...state, welcome: state.welcome === 'started' ? 'started' : 'dismissed' });
export const completeStep = (state: GuideState, id: GuideStepId): GuideState => state.steps[id] === 'done' ? state : { ...state, steps: { ...state.steps, [id]: 'done' } };
export const skipStep = (state: GuideState, id: GuideStepId): GuideState => state.steps[id] ? state : { ...state, steps: { ...state.steps, [id]: 'skipped' } };
export const reopenStep = (state: GuideState, id: GuideStepId): GuideState => {
  if (!state.steps[id]) return state;
  const { [id]: _removed, ...steps } = state.steps;
  return { ...state, steps };
};

export const selectGuide = (state: GuideState, id: GuideId): GuideState => state.current === id ? state : { ...state, current: id, returnTo: null };
/** Go deeper: open another guide and remember the step to come back to. */
export const goDeeper = (state: GuideState, guide: GuideId, from: GuideStepId): GuideState => ({ ...state, returnTo: { guide: state.current, step: from }, current: guide });
/** Back to Quick Guide: return to the guide and step that Go deeper left. */
export const backFromDeeper = (state: GuideState): GuideState => state.returnTo ? { ...state, current: state.returnTo.guide, returnTo: null } : state;

const stepIdsOf = (_state: GuideState, id: GuideId): readonly GuideStepId[] => getGuideStepIds(id);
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

/** Restart: forget this guide's outcomes and start it again from its first step. Other guides keep their progress. */
export const restartGuide = (state: GuideState, guide: GuideId = state.current): GuideState => {
  const own = new Set<GuideStepId>(getGuideStepIds(guide));
  const steps = Object.fromEntries(Object.entries(state.steps).filter(([id]) => !own.has(id as GuideStepId))) as GuideState['steps'];
  return { ...state, welcome: 'started', current: guide, steps, returnTo: null, open: true };
};

/** Every step of the guide has an outcome (done or skipped). */
export const guideFinished = (state: GuideState, guide: GuideId = state.current): boolean => nextStepId(state, guide) === null;

/**
 * Check saved progress against what is really on the Desk, so the Guide never contradicts the screen:
 * a Set already on the Desk finishes "Create your 52 card Set". Progress is never taken away here,
 * because the account record follows the person to devices whose Desk is still empty.
 * Returns the same object when nothing needs to change. `hasSet` is null while the Desk is still loading.
 */
export const reconcileGuideState = (state: GuideState, facts: { hasSet: boolean | null }): GuideState =>
  facts.hasSet && state.steps['start-deck'] !== 'done' ? completeStep(state, 'start-deck') : state;

/** The newer of two copies of the record (device and account). Ties keep the first. */
export const newerGuideState = (a: GuideState, b: GuideState): GuideState => b.updatedAt > a.updatedAt ? b : a;

const WELCOME_RANK: Record<GuideWelcome, number> = { pending: 0, dismissed: 1, started: 2 };
/**
 * Signing in folds the progress made as a guest on this device into the account record: finished
 * steps stay finished, a step finished in either copy counts, and the account keeps its own choices.
 */
export const mergeGuestGuideState = (account: GuideState, guest: GuideState): GuideState => {
  const steps = { ...account.steps };
  for (const id of GUIDE_STEP_IDS) {
    const theirs = guest.steps[id];
    if (theirs === 'done' || (theirs && !steps[id])) steps[id] = theirs;
  }
  return {
    ...account,
    welcome: WELCOME_RANK[guest.welcome] > WELCOME_RANK[account.welcome] ? guest.welcome : account.welcome,
    current: account.updatedAt ? account.current : guest.current,
    steps,
    open: account.open || guest.open,
  };
};

/** Nothing has been recorded in this copy yet. */
export const isBlankGuideState = (state: GuideState): boolean => state.welcome === 'pending' && !Object.keys(state.steps).length;
