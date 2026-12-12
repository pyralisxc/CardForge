import { expect, it } from 'vitest';
import { GUIDES, GUIDE_STEPS, getGuide, getGuideStepIds, getGuideSteps, stepForSet } from '@/features/guide/model/guideDefinition';
import {
  INITIAL_GUIDE_STATE, markTip, replayTips, backFromDeeper, backLabel, completeStep, goDeeper, dismissWelcome, doneCount, guideChipLabel, guideFinished, nextStepId, parseGuideState, reconcileGuideState, reopenStep, restartGuide, selectGuide, skipStep, startGuide, unfinishedStepIds, newerGuideState, mergeGuestGuideState, isBlankGuideState, setGuideOpen,
} from '@/features/guide/model/guideProgress';

it('walks the steps in order and counts only completed steps', () => {
  let state = startGuide(INITIAL_GUIDE_STATE);
  expect(nextStepId(state)).toBe('start-deck');
  state = skipStep(completeStep(state, 'start-deck'), 'open-set');
  expect(nextStepId(state)).toBe('edit-card');
  expect(doneCount(state)).toBe(1);
  expect(guideChipLabel(state)).toBe(`Quick Start · 1 of ${getGuide('first-set').stepIds.length}`);
  expect(unfinishedStepIds(state)).not.toContain('start-deck');
  expect(unfinishedStepIds(state)).toContain('open-set');
});

it('lets a skipped step be reopened but never downgrades a finished one', () => {
  const skipped = skipStep(INITIAL_GUIDE_STATE, 'heart');
  expect(skipped.steps.heart).toBe('skipped');
  expect(reopenStep(skipped, 'heart').steps.heart).toBeUndefined();
  const done = completeStep(INITIAL_GUIDE_STATE, 'heart');
  expect(skipStep(done, 'heart').steps.heart).toBe('done');
  expect(completeStep(skipped, 'heart').steps.heart).toBe('done');
});

it('declining the invitation keeps an already-started Guide started', () => {
  expect(dismissWelcome(INITIAL_GUIDE_STATE).welcome).toBe('dismissed');
  expect(dismissWelcome(startGuide(INITIAL_GUIDE_STATE)).welcome).toBe('started');
});

it('reads stored progress defensively', () => {
  expect(parseGuideState(null)).toEqual(INITIAL_GUIDE_STATE);
  expect(parseGuideState('nope')).toEqual(INITIAL_GUIDE_STATE);
  expect(parseGuideState({ welcome: 'started', steps: { 'open-set': 'done', bogus: 'done', heart: 'maybe' } }))
    .toEqual({ welcome: 'started', current: 'first-set', steps: { 'open-set': 'done' }, returnTo: null, open: false, tips: {}, updatedAt: 0 });
});

it('splits steps across guides without sharing or losing any', () => {
  const owned = GUIDES.flatMap((guide) => [...guide.stepIds]);
  expect(new Set(owned).size).toBe(owned.length);
  expect([...owned].sort()).toEqual(GUIDE_STEPS.map((step) => step.id).sort());
});

it('keeps one progress record while each guide counts only its own steps', () => {
  let state = completeStep(startGuide(INITIAL_GUIDE_STATE), 'roadmap-vote');
  expect(doneCount(state)).toBe(0);
  expect(doneCount(state, 'developer')).toBe(1);
  state = selectGuide(state, 'developer');
  expect(guideChipLabel(state)).toBe('Community · 1 of 3');
  expect(nextStepId(state)).toBe('heart');
  expect(parseGuideState({ ...state, current: 'nonsense' }).current).toBe('first-set');
  expect(parseGuideState(JSON.parse(JSON.stringify(state))).current).toBe('developer');
});

it('Quick Start is five steps that work on any Desk: make a Set, open it, change a card, change every card, export', () => {
  expect(getGuideStepIds('first-set')).toEqual(['start-deck', 'open-set', 'edit-card', 'template-look', 'output']);
  expect(getGuideSteps('first-set').every((step) => step.action.length <= 140 && (step.why?.length ?? 0) <= 80)).toBe(true);
  // No step assumes a particular starter: an empty Desk, a blank Set and any starter all fit.
  expect(getGuideSteps('first-set').some((step) => /52/.test(`${step.title} ${step.action} ${step.done}`))).toBe(false);
  expect(getGuideStepIds('more')).toEqual(['generate-list', 'keep-copy']);
});

it('an empty Set swaps Change a card for adding cards, and changes back once cards exist', () => {
  const step = getGuideSteps('first-set').find((entry) => entry.id === 'edit-card')!;
  expect(stepForSet(step, true).title).toBe('Add your first cards');
  expect(stepForSet(step, true).path).toEqual(['generate.add']);
  expect(stepForSet(step, false)).toBe(step);
  const other = getGuideSteps('first-set').find((entry) => entry.id === 'output')!;
  expect(stepForSet(other, true)).toBe(other);
});

it('Go deeper remembers the step and Back to Quick Start returns to it, with no second progress record', () => {
  let state = completeStep(completeStep(INITIAL_GUIDE_STATE, 'start-deck'), 'open-set');
  state = goDeeper(state, 'more', 'edit-card');
  expect(state.current).toBe('more');
  expect(backLabel(state, (id) => getGuide(id).short)).toBe('Back to Quick Start, step 3 of 5');
  expect(parseGuideState(state).returnTo).toEqual({ guide: 'first-set', step: 'edit-card' });
  state = backFromDeeper(state);
  expect(state.current).toBe('first-set');
  expect(state.returnTo).toBeNull();
  expect(nextStepId(state)).toBe('edit-card');
  expect(backLabel(state, (id) => getGuide(id).short)).toBeNull();
});

it('keeps Heart out of Quick Start and in the community guide', () => {
  expect(getGuideStepIds('first-set')).not.toContain('heart');
  expect(getGuideStepIds('developer')[0]).toBe('heart');
});

it('survives a reload: saved progress parses back to the same place', () => {
  const saved = JSON.parse(JSON.stringify(completeStep(completeStep(startGuide(INITIAL_GUIDE_STATE), 'start-deck'), 'open-set')));
  const state = parseGuideState(saved);
  expect(state.welcome).toBe('started');
  expect(nextStepId(state)).toBe('edit-card');
  expect(doneCount(state)).toBe(2);
});

it('Restart clears only the current guide and keeps the person opted in', () => {
  let state = completeStep(completeStep(completeStep(startGuide(INITIAL_GUIDE_STATE), 'start-deck'), 'open-set'), 'roadmap-vote');
  state = restartGuide(state);
  expect(nextStepId(state)).toBe('start-deck');
  expect(doneCount(state)).toBe(0);
  expect(state.welcome).toBe('started');
  expect(state.steps['roadmap-vote']).toBe('done');
  expect(restartGuide(goDeeper(state, 'more', 'edit-card')).returnTo).toBeNull();
});

it('Restart from a dismissed invitation opts the person in and a finished guide can restart', () => {
  let state = dismissWelcome(INITIAL_GUIDE_STATE);
  expect(restartGuide(state).welcome).toBe('started');
  for (const id of getGuideStepIds('first-set')) state = completeStep(state, id);
  expect(guideFinished(state)).toBe(true);
  expect(guideFinished(restartGuide(state))).toBe(false);
});

it('a Set already on the Desk finishes step 1 without a click, and waits while the Desk loads', () => {
  const fresh = startGuide(INITIAL_GUIDE_STATE);
  expect(reconcileGuideState(fresh, { hasSet: null })).toBe(fresh);
  const state = reconcileGuideState(skipStep(fresh, 'start-deck'), { hasSet: true });
  expect(state.steps['start-deck']).toBe('done');
  expect(nextStepId(state)).toBe('open-set');
  expect(reconcileGuideState(state, { hasSet: true })).toBe(state);
});

it('an empty Desk never takes progress away, because the account record follows the person to new devices', () => {
  let state = startGuide(INITIAL_GUIDE_STATE);
  for (const id of ['start-deck', 'open-set', 'edit-card'] as const) state = completeStep(state, id);
  expect(reconcileGuideState(state, { hasSet: false })).toBe(state);
  expect(reconcileGuideState(state, { hasSet: null })).toBe(state);
});

it('the newer copy wins and guest progress folds into the account on sign-in', () => {
  const account = { ...completeStep(startGuide(INITIAL_GUIDE_STATE), 'start-deck'), open: false, updatedAt: 10 };
  const device = { ...INITIAL_GUIDE_STATE, updatedAt: 5 };
  expect(newerGuideState(device, account)).toBe(account);
  expect(newerGuideState(account, device)).toBe(account);
  const guest = { ...skipStep(completeStep(startGuide(INITIAL_GUIDE_STATE), 'open-set'), 'edit-card'), updatedAt: 3 };
  const merged = mergeGuestGuideState(skipStep(account, 'open-set'), guest);
  expect(merged.steps).toEqual({ 'start-deck': 'done', 'open-set': 'done', 'edit-card': 'skipped' });
  expect(merged.welcome).toBe('started');
  expect(merged.open).toBe(true);
  expect(isBlankGuideState(INITIAL_GUIDE_STATE)).toBe(true);
  expect(isBlankGuideState(guest)).toBe(false);
});

it('opening the panel joins the Guide and minimizing remembers it', () => {
  const opened = setGuideOpen(INITIAL_GUIDE_STATE, true);
  expect(opened).toMatchObject({ open: true, welcome: 'started' });
  expect(setGuideOpen(opened, true)).toBe(opened);
  expect(setGuideOpen(opened, false)).toMatchObject({ open: false, welcome: 'started' });
  expect(setGuideOpen(INITIAL_GUIDE_STATE, false)).toBe(INITIAL_GUIDE_STATE);
  expect(parseGuideState({ open: true, updatedAt: 42 })).toMatchObject({ open: true, updatedAt: 42 });
});

it('a skipped first step is respected on an empty Desk and a finished Guide is never reset', () => {
  const skipped = skipStep(startGuide(INITIAL_GUIDE_STATE), 'start-deck');
  expect(reconcileGuideState(skipped, { hasSet: false })).toBe(skipped);
  let done = startGuide(INITIAL_GUIDE_STATE);
  for (const id of getGuideStepIds('first-set')) done = completeStep(done, id);
  expect(reconcileGuideState(done, { hasSet: false })).toBe(done);
});

it('the chip names the current guide while it has steps left, then reads Learn', () => {
  let state = startGuide(INITIAL_GUIDE_STATE);
  expect(guideChipLabel(state)).toBe('Quick Start · 0 of 5');
  for (const id of getGuideStepIds('first-set')) state = completeStep(state, id);
  expect(guideChipLabel(state)).toBe('Learn');
});

it('Organize your Desk teaches tagging, filtering and saved views', () => {
  expect(getGuideStepIds('organize')).toEqual(['tag-work', 'filter-desk', 'save-view']);
  expect(getGuideSteps('organize').every((step) => step.place === 'desk')).toBe(true);
});

it('keeps tips in the same record: used beats Got it, Replay shows them all again, and guests fold into the account', () => {
  let state = markTip(INITIAL_GUIDE_STATE, 'set-move', 'used');
  expect(markTip(state, 'set-move', 'seen')).toBe(state);
  state = markTip(state, 'desk-move', 'seen');
  expect(parseGuideState(JSON.parse(JSON.stringify(state))).tips).toEqual({ 'set-move': 'used', 'desk-move': 'seen' });
  expect(parseGuideState({ tips: { 'set-move': 'maybe', bogus: 'used' } }).tips).toEqual({});
  expect(replayTips(state).tips).toEqual({});
  expect(isBlankGuideState(markTip(INITIAL_GUIDE_STATE, 'desk-move', 'seen'))).toBe(false);
  const account = { ...markTip(INITIAL_GUIDE_STATE, 'card-browse', 'seen'), updatedAt: 10 };
  const guest = markTip(markTip(INITIAL_GUIDE_STATE, 'card-browse', 'used'), 'desk-filter', 'seen');
  expect(mergeGuestGuideState(account, guest).tips).toEqual({ 'card-browse': 'used', 'desk-filter': 'seen' });
});
