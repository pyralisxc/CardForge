import { expect, it } from 'vitest';
import { GUIDE_CONTROLS, GUIDE_TIPS, isGuideTipId, nextTipFor } from '@/features/guide/model/guideTips';

it('offers the first tip for a place that the person has not seen or used', () => {
  expect(nextTipFor({}, 'set', 0)?.id).toBe('set-move');
  expect(nextTipFor({ 'set-move': 'used' }, 'set', 0)?.id).toBe('set-arrange');
  expect(nextTipFor({ 'card-browse': 'seen' }, 'card', 0)).toBeNull();
  expect(nextTipFor({}, null, 100)).toBeNull();
});

it('waits for enough on the Desk before tips that need it', () => {
  expect(nextTipFor({ 'desk-move': 'seen' }, 'desk', 1)).toBeNull();
  expect(nextTipFor({ 'desk-move': 'seen' }, 'desk', 2)?.id).toBe('desk-select');
  expect(nextTipFor({ 'desk-move': 'seen', 'desk-select': 'seen' }, 'desk', 5)).toBeNull();
  expect(nextTipFor({ 'desk-move': 'seen', 'desk-select': 'seen' }, 'desk', 6)?.id).toBe('desk-filter');
});

it('keeps every tip to one short sentence or two and links controls only to real tips', () => {
  for (const tip of GUIDE_TIPS) {
    expect(tip.touch.length).toBeLessThanOrEqual(100);
    expect(tip.pointer.length).toBeLessThanOrEqual(100);
  }
  for (const control of Object.values(GUIDE_CONTROLS).flat()) {
    if (control.tip) expect(isGuideTipId(control.tip)).toBe(true);
  }
});

it("follows the person into a Set's tools with tips for each", () => {
  expect(nextTipFor({}, 'design', 0)?.id).toBe('design-actions');
  expect(nextTipFor({}, 'generate', 0)?.id).toBe('generate-rows');
  expect(nextTipFor({}, 'export', 0)?.id).toBe('export-tabletop');
  expect(GUIDE_TIPS.length).toBeGreaterThanOrEqual(15);
  for (const place of ['design', 'generate', 'export'] as const) expect(GUIDE_CONTROLS[place].length).toBeGreaterThan(0);
});
