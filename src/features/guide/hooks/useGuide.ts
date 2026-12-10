"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { readProjectPreferenceSafely, updateProjectPreference } from '@/features/project/client/persistence-preferences';
import { subscribeToGuideSteps } from '../lib/guideEvents';
import { getGuideStep, getGuideStepIds, hasGuide, type GuideId, type GuideStepId } from '../model/guideDefinition';
import {
  INITIAL_GUIDE_STATE, backFromDeeper, completeStep, goDeeper, dismissWelcome, guideFinished, nextStepId, parseGuideState, reconcileGuideState, reopenStep, restartGuide, selectGuide, skipStep, startGuide,
  type GuideState,
} from '../model/guideProgress';

/** What the Guide was showing, kept for this browser tab so a remounted Desk picks up where it was. */
const retainedView = new Map<string, { panelOpen: boolean; justDone: GuideStepId[]; look: { stepId: GuideStepId; index: number } | null; resumeDeclined: boolean }>();

const guideStorageKey = (scope: string) => `cardforge-guide:v1:${scope}`;

export interface GuideController {
  state: GuideState;
  /** The invitation is showing: opted in nowhere yet, empty Desk, readable progress. */
  welcomeVisible: boolean;
  panelOpen: boolean;
  /** A half-finished Guide on a fresh page load: offer Resume or Restart once, then leave it to the rail chip. */
  resumeVisible: boolean;
  declineResume: () => void;
  /** Start the current guide over from its first step and open it. */
  restart: () => void;
  /** Steps the person just finished and has not moved on from: the coach card shows their Done lines and Next. */
  justDone: GuideStepId[];
  /** Next: leave the Done line for the following step. */
  /** The look-only beat being shown after a finished step (spotlight a place, one line, Next), or null. */
  look: { stepId: GuideStepId; index: number } | null;
  /** Next: leave the Done line; walks into the finished step's look-only beats when it has any. */
  next: () => void;
  /** Next on a look-only beat: the following beat, or the end of them. */
  lookNext: (beats: number) => void;
  lookBack: () => void;
  start: () => void;
  declineWelcome: () => void;
  openPanel: () => void;
  closePanel: () => void;
  /** Switch which guide the chip and panel show. */
  select: (id: GuideId) => void;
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
export function useGuide({ scope, canInvite, hasSet = null }: { scope: string; canInvite: boolean; hasSet?: boolean | null }): GuideController {
  const key = guideStorageKey(scope);
  // The Desk remounts when a Set opens from some routes; what the person is looking at must survive that.
  const kept = retainedView.get(key);
  const [state, setState] = useState<GuideState>(INITIAL_GUIDE_STATE);
  const [readable, setReadable] = useState(false);
  const [panelOpen, setPanelOpen] = useState(kept?.panelOpen ?? false);
  const [justDone, setJustDone] = useState<GuideStepId[]>(kept?.justDone ?? []);
  const [resumeDeclined, setResumeDeclined] = useState(kept?.resumeDeclined ?? false);
  const [look, setLook] = useState<{ stepId: GuideStepId; index: number } | null>(kept?.look ?? null);
  const latest = useRef(state);
  latest.current = state;
  useEffect(() => { retainedView.set(key, { panelOpen, justDone, look, resumeDeclined }); }, [key, panelOpen, justDone, look, resumeDeclined]);
  const firstKey = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setReadable(false);
    // A new scope starts with the panel closed; a remount in the same scope keeps what was showing.
    if (firstKey.current !== null && firstKey.current !== key) { setPanelOpen(false); setJustDone([]); setLook(null); }
    firstKey.current = key;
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
    if (before.welcome === 'started' && before.steps[id] !== 'done' && getGuideStepIds(before.current).some((stepId) => stepId === id)) setJustDone((current) => current.includes(id) ? current : [...current, id]);
    apply((current) => completeStep(current, id));
  }, [apply]);

  useEffect(() => subscribeToGuideSteps(complete), [complete]);

  // Saved progress must agree with the Desk: a Set that exists finishes step 1, progress for a Set that is gone starts over.
  useEffect(() => {
    if (readable && reconcileGuideState(state, { hasSet }) !== state) apply((current) => reconcileGuideState(current, { hasSet }));
  }, [apply, hasSet, readable, state]);

  return useMemo(() => ({
    state,
    welcomeVisible: readable && canInvite && state.welcome === 'pending',
    panelOpen,
    resumeVisible: readable && state.welcome === 'started' && !panelOpen && !resumeDeclined && !guideFinished(state) && nextStepId(state) !== null,
    declineResume: () => setResumeDeclined(true),
    restart: () => { setJustDone([]); setLook(null); setPanelOpen(true); apply((current) => restartGuide(current)); },
    justDone,
    look,
    next: () => {
      const stepId = justDone.find((id) => getGuideStep(id)?.look?.length);
      setJustDone([]);
      setLook(stepId ? { stepId, index: 0 } : null);
    },
    lookNext: (beats) => setLook((current) => current && current.index + 1 < beats ? { ...current, index: current.index + 1 } : null),
    lookBack: () => setLook((current) => current && current.index > 0 ? { ...current, index: current.index - 1 } : current),
    start: () => { apply(startGuide); setPanelOpen(true); },
    declineWelcome: () => apply(dismissWelcome),
    openPanel: () => { setResumeDeclined(true); setPanelOpen(true); },
    closePanel: () => setPanelOpen(false),
    complete,
    goDeeper: (guide, from) => { if (hasGuide(guide)) { setJustDone([]); apply((current) => goDeeper(current, guide, from)); } },
    backFromDeeper: () => { setJustDone([]); apply(backFromDeeper); },
    select: (id) => { setJustDone([]); setLook(null); apply((current) => selectGuide(current, id)); },
    skip: (id) => apply((current) => skipStep(current, id)),
    reopen: (id) => apply((current) => reopenStep(current, id)),
  }), [apply, canInvite, complete, justDone, panelOpen, readable, resumeDeclined, state, look]);
}
