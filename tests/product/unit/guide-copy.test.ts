import { describe, expect, it } from 'vitest';
import { GUIDE_STEPS, type GuideStep } from '@/features/guide/model/guideDefinition';
import { isGuideTargetId, targetTokensIn } from '@/features/guide/model/guideTargets';

// Coach cards say what the person is doing and why, in everyday words, and nothing about how CardForge does it.
const BANNED = ['artifact', 'persistence', 'package', 'scope', 'schema', 'workspace', 'storage', 'indexeddb', 'localstorage', 'json', 'blob', 'serialize', 'payload', 'endpoint', 'sync'];

describe('coach card copy', () => {
  for (const step of GUIDE_STEPS as readonly GuideStep[]) {
    const texts = [step.title, step.action, step.done, step.definition, step.where].filter((text): text is string => Boolean(text));
    it(`${step.id}: one short action, no plumbing words, only real target tokens`, () => {
      expect(step.action.length).toBeLessThanOrEqual(140);
      for (const text of texts) {
        const lower = text.toLowerCase();
        expect(BANNED.filter((word) => new RegExp(`\\b${word}`).test(lower)), text).toEqual([]);
        expect(targetTokensIn(text).filter((id) => !isGuideTargetId(id)), text).toEqual([]);
      }
      for (const id of step.path ?? []) expect(isGuideTargetId(id)).toBe(true);
    });
  }
});
