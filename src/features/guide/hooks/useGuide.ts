"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { readProjectPreferenceSafely, removeProjectPreference, updateProjectPreference, writeProjectPreference } from '@/features/project/client/persistence-preferences';
import { isGuidePathOnScreen } from '../components/GuideCoachMark';
import { guideAccountIdOf, readAccountGuide, writeAccountGuide } from '../lib/guideAccountStore';
import { subscribeToGuideSteps, subscribeToGuideUse } from '../lib/guideEvents';
import { getGuideStep, getGuideStepIds, hasGuide, stepForSet, type GuideId, type GuideStep, type GuideStepId } from '../model/guideDefinition';
import {
  INITIAL_GUIDE_STATE, backFromDeeper, markTip, replayTips, completeStep, goDeeper, dismissWelcome, isBlankGuideState, mergeGuestGuideState, newerGuideState, nextStepId, parseGuideState, reconcileGuideState, reopenStep, restartGuide, selectGuide, setGuideOpen, skipStep, startGuide,
  type GuideState,
} from '../model/guideProgress';
import { getGuideTip, nextTipFor, type GuideTip, type GuidePlace } from '../model/guideTips';

/** How long a place has to stay put before a tip shows, so it never lands on top of a move still settling. */
const TIP_SETTLE_MS = 1500;

type GuideView = { justDone: GuideStepId | null; focus: GuideStepId | null; list: boolean };
const EMPTY_VIEW: GuideView = { justDone: null, focus: null, list: false };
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
  /** The Learn panel (steps, controls for this place, other guides) is showing instead of one step. */
  listOpen: boolean;
  showList: () => void;
  /** Open the panel straight on Learn, from Actions or a tip. */
  openLearn: () => void;
  /** Where the person is: the Desk, inside a Set, on one card, or in a Set's tool. */
  place: GuidePlace | null;
  /** The open Set has no cards yet, so a step that needs one shows how to add cards first. */
  setEmpty: boolean;
  /** The one tip showing now, or null. */
  tip: GuideTip | null;
  /** Got it: the tip is seen and never shows again. */
  dismissTip: () => void;
  /** Show every tip again, one at a time. */
  replayTips: () => void;
  /** Go to a step, done or not: take the person to where it happens and spotlight it. */
  goTo: (id: GuideStepId) => void;
  /** Leave a chosen step and carry on from the first unfinished one. */
  resume: () => void;
  restart: () => void;
  /** The step just finished: one Done line above whatever comes next. Nothing to press. */
  justDone: GuideStepId | null;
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
export function useGuide({ scope, canInvite, hasSet = null, navigate, place = null, itemCount = 0, setEmpty = false }: {
  scope: string; canInvite: boolean; hasSet?: boolean | null; navigate?: (step: GuideStep) => void;
  /** Where the person is, so tips and the Learn panel's controls fit the place. */
  place?: GuidePlace | null;
  /** How many items the Desk holds; some tips wait until there is enough to need them. */
  itemCount?: number;
  /** The open Set has no cards yet. */
  setEmpty?: boolean;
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
  const setEmptyRef = useRef(setEmpty);
  setEmptyRef.current = setEmpty;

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
    if (before.welcome === 'started' && before.steps[id] !== 'done' && getGuideStepIds(before.current).some((stepId) => stepId === id)) {
      // The spotlight moves straight on to the next step; nothing to press.
      setView((current) => ({ ...current, justDone: id, focus: current.focus === id ? null : current.focus }));
    }
    apply((current) => completeStep(current, id));
  }, [apply, setView]);

  useEffect(() => subscribeToGuideSteps(complete), [complete]);
  // Using the control a tip points at retires the tip. Checked first so a run of key presses writes nothing.
  useEffect(() => subscribeToGuideUse((id) => {
    if (latest.current.tips[id] !== 'used') apply((current) => markTip(current, id, 'used'));
  }), [apply]);

  // Tips: one at a time, at most one per visit to a place, only while nothing else from the Guide is on screen.
  const welcomeVisible = readable && canInvite && state.welcome === 'pending';
  const panelOpen = readable && state.open;
  const [tipShown, setTipShown] = useState<{ place: GuidePlace; id: GuideTip['id'] } | null>(null);
  const shownIn = useRef<GuidePlace | null>(null);
  useEffect(() => { if (shownIn.current !== place) { shownIn.current = null; setTipShown(null); } }, [place]);
  // Tips wait until the person has answered the welcome (started or declined), so nobody gets tips they never opted into the Guide for.
  // They also wait for a Set: an empty Desk teaches through its own empty state and Quick Start instead.
  const tipsWelcome = state.welcome !== 'pending' && hasSet === true;
  const candidate = readable && tipsWelcome && !welcomeVisible && !panelOpen && shownIn.current !== place ? nextTipFor(state.tips, place, itemCount) : null;
  useEffect(() => {
    if (!candidate || !place) return;
    const timer = window.setTimeout(() => { shownIn.current = place; setTipShown({ place, id: candidate.id }); }, TIP_SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [candidate, place]);
  const tip = tipShown && tipShown.place === place && !welcomeVisible && !panelOpen && !state.tips[tipShown.id]
    ? getGuideTip(tipShown.id)
    : null;

  // Saved progress must agree with the Desk: a Set that exists finishes step 1.
  useEffect(() => {
    if (readable && reconcileGuideState(state, { hasSet }) !== state) apply((current) => reconcileGuideState(current, { hasSet }));
  }, [apply, hasSet, readable, state]);

  const inGuide = (id: GuideStepId | null) => id !== null && getGuideStepIds(state.current).includes(id);
  const focus = inGuide(view.focus) ? view.focus : null;
  const stepId = focus ?? nextStepId(state);

  const goTo = useCallback((id: GuideStepId) => {
    const found = getGuideStep(id);
    const step = found ? stepForSet(found, setEmptyRef.current) : undefined;
    setView((current) => ({ ...current, focus: id, list: false, justDone: null }));
    apply((current) => setGuideOpen(current, true));
    // Already in view: spotlight it where it is. Otherwise the host takes the person there.
    if (step && (step.href ? window.location.pathname !== new URL(step.href, window.location.href).pathname : !isGuidePathOnScreen(step.path, step.prefer))) navigateRef.current?.(step);
  }, [apply, setView]);

  return useMemo(() => ({
    state,
    welcomeVisible,
    panelOpen,
    place,
    setEmpty,
    tip,
    dismissTip: () => { if (tip) apply((current) => markTip(current, tip.id, 'seen')); setTipShown(null); },
    replayTips: () => { shownIn.current = null; setTipShown(null); apply(replayTips); },
    openLearn: () => { setTipShown(null); setView((current) => ({ ...current, list: true, justDone: null, focus: null })); apply((current) => setGuideOpen(current, true)); },
    stepId,
    chosen: focus !== null,
    listOpen: view.list,
    showList: () => setView((current) => ({ ...current, list: true, justDone: null })),
    goTo,
    resume: () => setView((current) => ({ ...current, focus: null, list: false })),
    restart: () => { setView(() => EMPTY_VIEW); apply((current) => restartGuide(current)); },
    justDone: view.justDone,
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
  }), [apply, complete, focus, goTo, panelOpen, place, setEmpty, setView, state, stepId, tip, view, welcomeVisible]);
}
