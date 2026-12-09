import { expect, it } from 'vitest';
import { GUIDE_STEPS } from '@/features/guide/model/guideDefinition';
import {
  INITIAL_GUIDE_STATE, completeStep, dismissWelcome, doneCount, guideChipLabel, nextStepId, parseGuideState, reopenStep, skipStep, startGuide, unfinishedStepIds,
} from '@/features/guide/model/guideProgress';

it('walks the steps in order and counts only completed steps', () => {
  let state = startGuide(INITIAL_GUIDE_STATE);
  expect(nextStepId(state)).toBe('start-deck');
  state = skipStep(completeStep(state, 'start-deck'), 'open-set');
  expect(nextStepId(state)).toBe('edit-card');
  expect(doneCount(state)).toBe(1);
  expect(guideChipLabel(state)).toBe(`Guide · 1 of ${GUIDE_STEPS.length}`);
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
    .toEqual({ welcome: 'started', steps: { 'open-set': 'done' } });
});
