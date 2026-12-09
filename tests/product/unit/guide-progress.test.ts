import { expect, it } from 'vitest';
import { GUIDES, GUIDE_STEPS, getGuide, getGuideStepIds, getGuideSteps } from '@/features/guide/model/guideDefinition';
import {
  INITIAL_GUIDE_STATE, backFromDeeper, backLabel, chooseRoute, completeStep, goDeeper, dismissWelcome, doneCount, guideChipLabel, nextStepId, parseGuideState, reopenStep, selectGuide, skipStep, startGuide, unfinishedStepIds,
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
    .toEqual({ welcome: 'started', current: 'first-set', steps: { 'open-set': 'done' }, defined: [], route: 'deck', returnTo: null });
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
  expect(nextStepId(state)).toBe('roadmap-suggest');
  expect(parseGuideState({ ...state, current: 'nonsense' }).current).toBe('first-set');
  expect(parseGuideState(JSON.parse(JSON.stringify(state))).current).toBe('developer');
});

it('explains a step once: completing or skipping marks its definition as shown and replay keeps it hidden', () => {
  let state = completeStep(INITIAL_GUIDE_STATE, 'edit-card');
  expect(state.defined).toEqual(['edit-card']);
  state = reopenStep(state, 'edit-card');
  expect(state.steps['edit-card']).toBeUndefined();
  expect(state.defined).toEqual(['edit-card']);
  expect(skipStep(state, 'output').defined).toEqual(['edit-card', 'output']);
  expect(parseGuideState({ defined: ['output', 'bogus'] }).defined).toEqual(['output']);
});

it('starting from your own content reorders the Quick Guide so cards come first and keeps the choice', () => {
  const deck = getGuideStepIds('first-set', 'deck');
  const own = getGuideStepIds('first-set', 'own');
  expect(deck).toHaveLength(7);
  expect([...own].sort()).toEqual([...deck].sort());
  expect(own.indexOf('generate-list')).toBeLessThan(own.indexOf('edit-card'));
  expect(getGuideSteps('first-set', 'own').find((step) => step.id === 'generate-list')?.title).toBe('Add your first cards');
  expect(getGuideSteps('first-set', 'deck').find((step) => step.id === 'generate-list')?.title).toBe('Make cards from a list');
  let state = chooseRoute(startGuide(INITIAL_GUIDE_STATE), 'own');
  state = completeStep(completeStep(state, 'start-deck'), 'open-set');
  expect(nextStepId(state)).toBe('generate-list');
  expect(parseGuideState(state).route).toBe('own');
  expect(guideChipLabel(state)).toBe('Guide · 2 of 7');
});

it('Go deeper remembers the step and Back to Quick Guide returns to it, with no second progress record', () => {
  let state = completeStep(completeStep(INITIAL_GUIDE_STATE, 'start-deck'), 'open-set');
  state = goDeeper(state, 'developer', 'edit-card');
  expect(state.current).toBe('developer');
  expect(backLabel(state, (id) => getGuide(id).short)).toBe('Back to Quick Guide, step 3 of 7');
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
