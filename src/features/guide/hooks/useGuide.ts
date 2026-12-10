"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { readProjectPreferenceSafely, removeProjectPreference, updateProjectPreference, writeProjectPreference } from '@/features/project/client/persistence-preferences';
import { isGuidePathOnScreen } from '../components/GuideCoachMark';
import { guideAccountIdOf, readAccountGuide, writeAccountGuide } from '../lib/guideAccountStore';
import { subscribeToGuideSteps } from '../lib/guideEvents';
import { getGuideStep, getGuideStepIds, hasGuide, type GuideId, type GuideStep, type GuideStepId } from '../model/guideDefinition';
import {
  INITIAL_GUIDE_STATE, backFromDeeper, completeStep, goDeeper, dismissWelcome, isBlankGuideState, mergeGuestGuideState, newerGuideState, nextStepId, parseGuideState, reconcileGuideState, reopenStep, restartGuide, selectGuide, setGuideOpen, skipStep, startGuide,
  type GuideState,
} from '../model/guideProgress';

type GuideView = { justDone: GuideStepId | null; look: { stepId: GuideStepId; index: number } | null; focus: GuideStepId | null; list: boolean };
const EMPTY_VIEW: GuideView = { justDone: null, look: null, focus: null, list: false };
/** What the Guide was showing, kept for this browser tab so a remounted Desk picks up where it was. */
const retainedView = new Map<string, GuideView>();

const guideStorageKey = (scope: string) => `cardforge-guide:v1:${scope}`;
const GUEST_KEY = guideStorageKey('guest');

export interface GuideController {
  state: GuideState;
  /** The invitation is showing: not asked yet, empty Desk, progress read. */
  welcomeVisible: boolean;
  panelOpen: boolean;
  /** The step the panel is on: one the person chose from the list, else the first step without an outcome. */
  stepId: GuideStepId | null;
  /** The person chose a step themselves (it may be done already: replaying it). */
  chosen: boolean;
  /** The list of every step is showing instead of one step. */
  listOpen: boolean;
  showList: () => void;
  /** Go to a step, done or not: take the person to where it happens and spotlight it. */
  goTo: (id: GuideStepId) => void;
  /** Leave a chosen step and carry on from the first unfinished one. */
  resume: () => void;
  restart: () => void;
  /** The step just finished: one Done line above whatever comes next. Nothing to press. */
  justDone: GuideStepId | null;
  /** The look-only beat being shown after a finished step, or null. */
  look: { stepId: GuideStepId; index: number } | null;
  lookNext: (beats: number) => void;
  lookBack: () => void;
  start: () => void;
  declineWelcome: () => void;
  openPanel: () => void;
  closePanel: () => void;
  select: (id: GuideId) => void;
  goDeeper: (guide: string, from: GuideStepId) => void;
  backFromDeeper: () => void;
  complete: (id: GuideStepId) => void;
  skip: (id: GuideStepId) => void;
  reopen: (id: GuideStepId) => void;
}

/**
 * One Guide record per person. Signed in, it lives on the account and follows them to every browser
 * and device; this browser keeps a copy so the Guide shows at once and works offline. As a guest it lives
 * on this device and folds into the account on sign-in. The newer copy wins. An unreadable device copy
 * never opens the invitation.
 *
 * `navigate` takes the person to where a step happens (back to the Desk, into a Set, a page) when its
 * control is not on screen. The host owns navigation; the Guide never presses anything itself.
 */
export function useGuide({ scope, canInvite, hasSet = null, navigate }: {
  scope: string; canInvite: boolean; hasSet?: boolean | null; navigate?: (step: GuideStep) => void;
}): GuideController {
  const key = guideStorageKey(scope);
  const [state, setState] = useState<GuideState>(INITIAL_GUIDE_STATE);
  const [readable, setReadable] = useState(false);
  const [view, setViewState] = useState<GuideView>(() => retainedView.get(key) ?? EMPTY_VIEW);
  const setView = useCallback((change: (current: GuideView) => GuideView) => setViewState((current) => {
    const next = change(current);
    retainedView.set(key, next);
    return next;
  }), [key]);
  const latest = useRef(state);
  latest.current = state;
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;

  useEffect(() => {
    let cancelled = false;
    setReadable(false);
    setViewState(retainedView.get(key) ?? EMPTY_VIEW);
    void (async () => {
      const local = await readProjectPreferenceSafely<unknown>(key);
      if (cancelled || local.kind === 'unavailable') return;
      let record = local.kind === 'available' ? parseGuideState(local.value) : INITIAL_GUIDE_STATE;
      setState(record);
      if (guideAccountIdOf(scope)) {
        const [remote, guest] = await Promise.all([readAccountGuide(scope), readProjectPreferenceSafely<unknown>(GUEST_KEY)]);
        if (cancelled) return;
        const before = record;
        if (remote !== 'unavailable') record = newerGuideState(record, parseGuideState(remote));
        const guestRecord = guest.kind === 'available' ? parseGuideState(guest.value) : null;
        if (guestRecord && !isBlankGuideState(guestRecord)) {
          record = { ...mergeGuestGuideState(record, guestRecord), updatedAt: Date.now() };
          // The guest's progress now belongs to the account, like the guest's Sets.
          void removeProjectPreference(GUEST_KEY).catch(() => {});
        }
        if (record !== before) void writeProjectPreference(key, record).catch(() => {});
        if (remote !== 'unavailable' && JSON.stringify(record) !== JSON.stringify(parseGuideState(remote))) void writeAccountGuide(scope, record);
        setState(record);
      }
      setReadable(true);
    })();
    return () => { cancelled = true; };
  }, [key, scope]);

  const apply = useCallback((reduce: (current: GuideState) => GuideState) => {
    void updateProjectPreference<GuideState>(key, (raw) => {
      const current = parseGuideState(raw);
      const next = reduce(current);
      return next === current ? current : { ...next, updatedAt: Date.now() };
    }).then((next) => {
      if (next !== latest.current && next.updatedAt !== latest.current.updatedAt) void writeAccountGuide(scope, next);
      setState(next);
    }).catch(() => {});
  }, [key, scope]);

  const complete = useCallback((id: GuideStepId) => {
    const before = latest.current;
    // The Done line is for a step in the guide the person is following, finished for the first time.
    // Its look-only beats follow only when the person was on that step, not while they chose another one.
    if (before.welcome === 'started' && before.steps[id] !== 'done' && getGuideStepIds(before.current).some((stepId) => stepId === id)) {
      setView((current) => {
        const following = current.focus === null || current.focus === id;
        return { ...current, justDone: id, focus: current.focus === id ? null : current.focus, look: following && getGuideStep(id)?.look?.length ? { stepId: id, index: 0 } : current.look };
      });
    }
    apply((current) => completeStep(current, id));
  }, [apply, setView]);

  useEffect(() => subscribeToGuideSteps(complete), [complete]);

  // Saved progress must agree with the Desk: a Set that exists finishes step 1.
  useEffect(() => {
    if (readable && reconcileGuideState(state, { hasSet }) !== state) apply((current) => reconcileGuideState(current, { hasSet }));
  }, [apply, hasSet, readable, state]);

  const inGuide = (id: GuideStepId | null) => id !== null && getGuideStepIds(state.current).includes(id);
  const focus = inGuide(view.focus) ? view.focus : null;
  const stepId = focus ?? nextStepId(state);

  const goTo = useCallback((id: GuideStepId) => {
    const step = getGuideStep(id);
    setView((current) => ({ ...current, focus: id, list: false, justDone: null, look: null }));
    apply((current) => setGuideOpen(current, true));
    // Already in view: spotlight it where it is. Otherwise the host takes the person there.
    if (step && (step.href ? window.location.pathname !== new URL(step.href, window.location.href).pathname : !isGuidePathOnScreen(step.path, step.prefer))) navigateRef.current?.(step);
  }, [apply, setView]);

  return useMemo(() => ({
    state,
    welcomeVisible: readable && canInvite && state.welcome === 'pending',
    panelOpen: readable && state.open,
    stepId,
    chosen: focus !== null,
    listOpen: view.list,
    showList: () => setView((current) => ({ ...current, list: true, justDone: null, look: null })),
    goTo,
    resume: () => setView((current) => ({ ...current, focus: null, list: false })),
    restart: () => { setView(() => EMPTY_VIEW); apply((current) => restartGuide(current)); },
    justDone: view.justDone,
    look: view.look,
    lookNext: (beats) => setView((current) => ({ ...current, look: current.look && current.look.index + 1 < beats ? { ...current.look, index: current.look.index + 1 } : null })),
    lookBack: () => setView((current) => ({ ...current, look: current.look && current.look.index > 0 ? { ...current.look, index: current.look.index - 1 } : current.look })),
    start: () => apply(startGuide),
    declineWelcome: () => apply(dismissWelcome),
    openPanel: () => apply((current) => setGuideOpen(current, true)),
    closePanel: () => apply((current) => setGuideOpen(current, false)),
    complete,
    goDeeper: (guide, from) => { if (hasGuide(guide)) { setView(() => EMPTY_VIEW); apply((current) => goDeeper(current, guide, from)); } },
    backFromDeeper: () => { setView(() => EMPTY_VIEW); apply(backFromDeeper); },
    select: (id) => { setView(() => EMPTY_VIEW); apply((current) => selectGuide(current, id)); },
    skip: (id) => { setView((current) => ({ ...current, focus: null, justDone: null })); apply((current) => skipStep(current, id)); },
    reopen: (id) => apply((current) => reopenStep(current, id)),
  }), [apply, canInvite, complete, focus, goTo, readable, setView, state, stepId, view]);
}
