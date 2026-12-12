import { describe, expect, it } from 'vitest';
import { overlaps, panelFrame, placePopover } from '@/features/guide/components/GuideSurface';

const view = { width: 1000, height: 700 };
const size = { width: 320, height: 160 };

it('puts the card below the lit control when there is room, above when there is not', () => {
  const below = placePopover([{ top: 100, left: 400, width: 80, height: 40 }], size, view);
  expect(below && below.top).toBeGreaterThanOrEqual(140);
  const above = placePopover([{ top: 600, left: 400, width: 80, height: 40 }], size, view);
  expect(above && above.top + size.height).toBeLessThanOrEqual(600);
});

it('stays on screen and beside a tall control, or docks (null) when nothing fits beside it', () => {
  const edge = placePopover([{ top: 100, left: 960, width: 30, height: 30 }], size, view);
  expect(edge && edge.left + size.width).toBeLessThanOrEqual(988);
  const side = placePopover([{ top: 20, left: 40, width: 100, height: 660 }], size, view);
  expect(side && side.left).toBeGreaterThanOrEqual(140);
  expect(placePopover([{ top: 0, left: 0, width: 1000, height: 700 }], size, view)).toBeNull();
});

it('never sits on any lit place: with no clear spot beside the control it docks instead of covering one', () => {
  const phone = { width: 390, height: 760 };
  const card = { width: 366, height: 190 };
  const control = { top: 60, left: 20, width: 350, height: 300 };
  const placed = placePopover([control], card, phone);
  expect(placed && placed.top).toBeGreaterThanOrEqual(control.top + control.height);
  const lower = { top: 400, left: 20, width: 350, height: 300 };
  expect(placePopover([control, lower], card, phone)).toBeNull();
  const sheet = { top: 340, left: 0, width: 390, height: 420 };
  expect(placePopover([sheet, { top: 60, left: 100, width: 190, height: 280 }], { width: 366, height: 150 }, phone)).toBeNull();
});

it('never covers its target on a phone, a tablet or a laptop, wherever the control is', () => {
  const screens = [{ width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1440, height: 900 }];
  for (const screen of screens) {
    const card = { width: Math.min(320, screen.width - 24), height: 170 };
    for (let top = 0; top < screen.height; top += 60) {
      for (let left = 0; left < screen.width; left += 60) {
        for (const [width, height] of [[44, 44], [160, 48], [screen.width, 120], [240, 320]]) {
          const target = { top, left, width: Math.min(width, screen.width - left), height: Math.min(height, screen.height - top) };
          const placed = placePopover([target], card, screen);
          if (placed) expect(overlaps({ ...placed, ...card }, target)).toBe(false);
        }
      }
    }
  }
});

describe('panelFrame', () => {
  const area = { top: 56, left: 0, width: 1180, height: 720 };

  it('docks at the top right of the free area until the person moves it', () => {
    expect(panelFrame(null, area, 300)).toEqual({ left: 1180 - 336 - 12, top: 56 + 12, width: 336, height: 300 });
  });

  it('keeps a moved or resized panel inside the free area', () => {
    const moved = panelFrame({ left: -400, top: 9000, width: 2000, height: 50 }, area, 300);
    expect(moved.left).toBeGreaterThanOrEqual(area.left + 12);
    expect(moved.left + moved.width).toBeLessThanOrEqual(area.width - 12);
    expect(moved.height).toBeGreaterThanOrEqual(160);
    expect(moved.top + moved.height).toBeLessThanOrEqual(area.height - 12);
    expect(moved.top).toBeGreaterThanOrEqual(area.top + 12);
  });

  it('keeps a place the person chose when it fits', () => {
    expect(panelFrame({ left: 200, top: 120, width: 300, height: 260 }, area, 400)).toEqual({ left: 200, top: 120, width: 300, height: 260 });
  });
});
