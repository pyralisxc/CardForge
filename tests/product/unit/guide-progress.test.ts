import { expect, it } from 'vitest';
import { GUIDES, GUIDE_STEPS, getGuide, getGuideStepIds, getGuideSteps } from '@/features/guide/model/guideDefinition';
import {
  INITIAL_GUIDE_STATE, backFromDeeper, backLabel, completeStep, goDeeper, dismissWelcome, doneCount, guideChipLabel, guideFinished, nextStepId, parseGuideState, reconcileGuideState, reopenStep, restartGuide, selectGuide, skipStep, startGuide, unfinishedStepIds,
} from '@/features/guide/model/guideProgress';

it('walks the steps in order and counts only completed steps', () => {
  let state = startGuide(INITIAL_GUIDE_STATE);
  expect(nextStepId(state)).toBe('start-deck');
  state = skipStep(completeStep(state, 'start-deck'), 'open-set');
  expect(nextStepId(state)).toBe('edit-card');
  expect(doneCount(state)).toBe(1);
  expect(guideChipLabel(state)).toBe(`Guide · 1 of ${getGuide('first-set').stepIds.length}`);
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
    .toEqual({ welcome: 'started', current: 'first-set', steps: { 'open-set': 'done' }, returnTo: null });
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
  expect(guideChipLabel(state)).toBe('Guide · 1 of 3');
  expect(nextStepId(state)).toBe('heart');
  expect(parseGuideState({ ...state, current: 'nonsense' }).current).toBe('first-set');
  expect(parseGuideState(JSON.parse(JSON.stringify(state))).current).toBe('developer');
});

it('the Quick Guide is four steps: create the 52 card Set, explore, change a card, export', () => {
  expect(getGuideStepIds('first-set')).toEqual(['start-deck', 'open-set', 'edit-card', 'output']);
  expect(getGuideSteps('first-set').every((step) => step.action.length <= 140)).toBe(true);
  expect(getGuideStepIds('more')).toEqual(['template-look', 'generate-list', 'keep-copy']);
});

it('Go deeper remembers the step and Back to Quick Guide returns to it, with no second progress record', () => {
  let state = completeStep(completeStep(INITIAL_GUIDE_STATE, 'start-deck'), 'open-set');
  state = goDeeper(state, 'more', 'edit-card');
  expect(state.current).toBe('more');
  expect(backLabel(state, (id) => getGuide(id).short)).toBe('Back to Quick Guide, step 3 of 4');
  expect(parseGuideState(state).returnTo).toEqual({ guide: 'first-set', step: 'edit-card' });
  state = backFromDeeper(state);
  expect(state.current).toBe('first-set');
  expect(state.returnTo).toBeNull();
  expect(nextStepId(state)).toBe('edit-card');
  expect(backLabel(state, (id) => getGuide(id).short)).toBeNull();
});

it('keeps Heart out of the Quick Guide and in the developer guide', () => {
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

it('progress for a Set that no longer exists starts over instead of pointing at nothing', () => {
  let state = startGuide(INITIAL_GUIDE_STATE);
  for (const id of ['start-deck', 'open-set', 'edit-card'] as const) state = completeStep(state, id);
  state = completeStep(state, 'roadmap-vote');
  const healed = reconcileGuideState(state, { hasSet: false });
  expect(nextStepId(healed)).toBe('start-deck');
  expect(healed.welcome).toBe('started');
  expect(healed.steps['roadmap-vote']).toBe('done');
  expect(reconcileGuideState(healed, { hasSet: false })).toBe(healed);
});

it('a skipped first step is respected on an empty Desk and a finished Guide is never reset', () => {
  const skipped = skipStep(startGuide(INITIAL_GUIDE_STATE), 'start-deck');
  expect(reconcileGuideState(skipped, { hasSet: false })).toBe(skipped);
  let done = startGuide(INITIAL_GUIDE_STATE);
  for (const id of getGuideStepIds('first-set')) done = completeStep(done, id);
  expect(reconcileGuideState(done, { hasSet: false })).toBe(done);
});
