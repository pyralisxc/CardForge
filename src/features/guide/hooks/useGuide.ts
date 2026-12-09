"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { readProjectPreferenceSafely, updateProjectPreference } from '@/features/project/client/persistence-preferences';
import { subscribeToGuideSteps } from '../lib/guideEvents';
import { getGuideStepIds, hasGuide, type GuideId, type GuideRoute, type GuideStepId } from '../model/guideDefinition';
import {
  INITIAL_GUIDE_STATE, backFromDeeper, chooseRoute, completeStep, goDeeper, dismissWelcome, parseGuideState, reopenStep, selectGuide, skipStep, startGuide,
  type GuideState,
} from '../model/guideProgress';

const guideStorageKey = (scope: string) => `cardforge-guide:v1:${scope}`;

export interface GuideController {
  state: GuideState;
  /** The invitation is showing: opted in nowhere yet, empty Desk, readable progress. */
  welcomeVisible: boolean;
  panelOpen: boolean;
  /** Steps the person just finished and has not moved on from: the coach card shows their Done lines and Next. */
  justDone: GuideStepId[];
  /** Next: leave the Done line for the following step. */
  next: (following?: GuideStepId | null) => void;
  /** The step whose control Show me is outlining. Lives here, not in the panel, because the panel remounts when a Set opens. */
  showFor: GuideStepId | null;
  show: (id: GuideStepId | null) => void;
  start: () => void;
  declineWelcome: () => void;
  openPanel: () => void;
  closePanel: () => void;
  /** Switch which guide the chip and panel show. */
  select: (id: GuideId) => void;
  /** Remember how the person starts (the deck or their own content); Replay keeps it. */
  chooseRoute: (route: GuideRoute) => void;
  /** Open a step's bigger walkthrough, remembering the step to come back to. No-op until that guide exists. */
  goDeeper: (guide: string, from: GuideStepId) => void;
  /** Back to Quick Guide: return to the step Go deeper left. */
  backFromDeeper: () => void;
  complete: (id: GuideStepId) => void;
  skip: (id: GuideStepId) => void;
  reopen: (id: GuideStepId) => void;
}

/**
 * Guide progress is learning state in this browser, keyed by account scope so two people
 * sharing a computer never share progress. An unreadable record never opens the invitation.
 */
export function useGuide({ scope, canInvite }: { scope: string; canInvite: boolean }): GuideController {
  const key = guideStorageKey(scope);
  const [state, setState] = useState<GuideState>(INITIAL_GUIDE_STATE);
  const [readable, setReadable] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [justDone, setJustDone] = useState<GuideStepId[]>([]);
  const [showFor, setShowFor] = useState<GuideStepId | null>(null);
  const latest = useRef(state);
  latest.current = state;

  useEffect(() => {
    let cancelled = false;
    setReadable(false);
    setPanelOpen(false);
    setJustDone([]);
    setShowFor(null);
    void readProjectPreferenceSafely<unknown>(key).then((result) => {
      if (cancelled || result.kind === 'unavailable') return;
      setState(result.kind === 'available' ? parseGuideState(result.value) : INITIAL_GUIDE_STATE);
      setReadable(true);
    });
    return () => { cancelled = true; };
  }, [key]);

  const apply = useCallback((reduce: (current: GuideState) => GuideState) => {
    void updateProjectPreference<GuideState>(key, (current) => reduce(parseGuideState(current))).then(setState).catch(() => {});
  }, [key]);

  const complete = useCallback((id: GuideStepId) => {
    const before = latest.current;
    // The Done line is for a step in the guide the person is following, finished for the first time.
    if (before.welcome === 'started' && before.steps[id] !== 'done' && getGuideStepIds(before.current, before.route).some((stepId) => stepId === id)) setJustDone((current) => current.includes(id) ? current : [...current, id]);
    apply((current) => completeStep(current, id));
  }, [apply]);

  useEffect(() => subscribeToGuideSteps(complete), [complete]);

  return useMemo(() => ({
    state,
    welcomeVisible: readable && canInvite && state.welcome === 'pending',
    panelOpen,
    justDone,
    next: (following) => { setJustDone([]); if (following !== undefined) setShowFor(following); },
    showFor,
    show: setShowFor,
    start: () => { apply(startGuide); setPanelOpen(true); },
    declineWelcome: () => apply(dismissWelcome),
    openPanel: () => setPanelOpen(true),
    closePanel: () => setPanelOpen(false),
    complete,
    chooseRoute: (route) => apply((current) => chooseRoute(current, route)),
    goDeeper: (guide, from) => { if (hasGuide(guide)) { setJustDone([]); apply((current) => goDeeper(current, guide, from)); } },
    backFromDeeper: () => { setJustDone([]); apply(backFromDeeper); },
    select: (id) => { setJustDone([]); apply((current) => selectGuide(current, id)); },
    skip: (id) => apply((current) => skipStep(current, id)),
    reopen: (id) => apply((current) => reopenStep(current, id)),
  }), [apply, canInvite, complete, justDone, panelOpen, readable, showFor, state]);
}
