import { expect, it } from 'vitest';
import { placePopover } from '@/features/guide/components/GuideSurface';

const view = { width: 1000, height: 700 };
const size = { width: 320, height: 160 };

it('puts the popover below the spotlighted control when there is room, above when there is not', () => {
  const below = placePopover([{ top: 100, left: 400, width: 80, height: 40 }], size, view);
  expect(below && below.top).toBeGreaterThanOrEqual(140);
  const above = placePopover([{ top: 600, left: 400, width: 80, height: 40 }], size, view);
  expect(above && above.top + size.height).toBeLessThanOrEqual(600);
});

it('stays on screen and beside a tall control, or docks (null) when nothing fits', () => {
  const edge = placePopover([{ top: 100, left: 960, width: 30, height: 30 }], size, view);
  expect(edge && edge.left + size.width).toBeLessThanOrEqual(988);
  const side = placePopover([{ top: 20, left: 40, width: 100, height: 660 }], size, view);
  expect(side && side.left).toBeGreaterThanOrEqual(140);
  expect(placePopover([{ top: 0, left: 0, width: 1000, height: 700 }], size, view)).toBeNull();
});

it('avoids every lit place when it can, else keeps the control to press uncovered, and on a phone uses the screen edge farthest from the control', () => {
  const phone = { width: 390, height: 760 };
  const card = { width: 366, height: 190 };
  const control = { top: 60, left: 20, width: 350, height: 300 };
  const placed = placePopover([control], card, phone);
  expect(placed && placed.top).toBeGreaterThanOrEqual(control.top + control.height);
  const lower = { top: 400, left: 20, width: 350, height: 300 };
  const around = placePopover([control, lower], card, phone);
  expect(around && around.top).toBeGreaterThanOrEqual(control.top + control.height);
  const sheet = { top: 340, left: 0, width: 390, height: 420 };
  const lit = placePopover([sheet, { top: 60, left: 100, width: 190, height: 280 }], { width: 366, height: 150 }, phone);
  expect(lit && lit.top + 150).toBeLessThanOrEqual(sheet.top);
});
