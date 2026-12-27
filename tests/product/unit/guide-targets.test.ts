import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GUIDE_STEPS } from '@/features/guide/model/guideDefinition';
import { showMeCandidates, GUIDE_TARGET_IDS, GUIDE_TARGETS, expandTargetLabels, isGuideTargetId, targetFallback, targetTokensIn } from '@/features/guide/model/guideTargets';

const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? walk(path) : /\.(tsx?)$/.test(name) ? [path] : [];
});
const sourceFiles = walk('src');
const guideFiles = sourceFiles.filter((file) => file.replaceAll('\\', '/').startsWith('src/features/guide/'));
// A control carries a target either as a plain attribute or inside a conditional expression.
const carriers = (text: string): string[] => [...text.matchAll(/data-guide-anchor=(?:"([^"]+)"|\{([^}]*)\})/g)].flatMap((m) => m[1] ? [m[1]] : [...m[2].matchAll(/\?\s*'([^']+)'/g)].map((q) => q[1]));
// Shared menus (the Set action list) carry targets through a `…GuideAnchors` map of action id to target.
const mappedCarriers = (text: string): string[] => [...text.matchAll(/GuideAnchors[^=]*=\s*\{([^}]*)\}/g)].flatMap((m) => [...m[1].matchAll(/:\s*'([^']+)'/g)].map((q) => q[1]));
const anchored = (id: string) => sourceFiles.some((file) => {
  if (guideFiles.includes(file)) return false;
  const text = readFileSync(file, 'utf8');
  return carriers(text).includes(id) || mappedCarriers(text).includes(id);
});

describe('guide targets', () => {
  it('every registered target is carried by a real control, so removing a guided control fails CI', () => {
    const missing = GUIDE_TARGET_IDS.filter((id) => !anchored(id));
    expect(missing).toEqual([]);
  });

  it('no control carries an unregistered target id', () => {
    const used = sourceFiles.filter((file) => !guideFiles.includes(file)).flatMap((file) => carriers(readFileSync(file, 'utf8')));
    expect(used.filter((id) => !isGuideTargetId(id))).toEqual([]);
  });

  it('every step anchor and fallback names a registered target', () => {
    for (const step of GUIDE_STEPS) if ('anchor' in step && step.anchor) expect(isGuideTargetId(step.anchor)).toBe(true);
    for (const id of GUIDE_TARGET_IDS) { const fallback = targetFallback(id); if (fallback) expect(isGuideTargetId(fallback)).toBe(true); }
    expect(Object.keys(GUIDE_TARGETS).length).toBeGreaterThan(5);
  });

  it('reads labels from the real control and falls back to the written label', () => {
    expect(expandTargetLabels('Press {card.edit}.', (id) => (id === 'card.edit' ? 'Change' : null))).toBe('Press Change.');
    expect(expandTargetLabels('Press {template.design}.', () => null)).toBe('Press Design.');
    expect(expandTargetLabels('Press {nope.here}.', () => null)).toBe('Press {nope.here}.');
    expect(targetTokensIn('Press {card.edit}, then {output.open}')).toEqual(['card.edit', 'output.open']);
  });

  it('Show me points at the furthest control of the path that is on screen, then at what holds it', () => {
    expect(showMeCandidates(['set.new', 'set.starter'])).toEqual(['set.starter', 'set.new']);
    expect(showMeCandidates(['set.more', 'keep.copy'])).toEqual(['keep.copy', 'set.more', 'set.back', 'set.open']);
    expect(showMeCandidates(['output.open'])).toEqual(['output.open', 'set.more', 'set.back', 'set.open']);
    expect(showMeCandidates(['template.design'])).toEqual(['template.design', 'actions.more', 'set.back', 'set.open']);
    // A step inside a Set, seen from the Desk, lights the Set's Open button first.
    expect(showMeCandidates(['card.pick', 'card.edit'])).toEqual(['card.edit', 'card.pick', 'set.open']);
  });

  it('the Guide feature never imports the app shell', () => {
    const offenders = guideFiles.filter((file) => /from ['"]@\/features\/app-shell/.test(readFileSync(file, 'utf8')));
    expect(offenders).toEqual([]);
  });
});
