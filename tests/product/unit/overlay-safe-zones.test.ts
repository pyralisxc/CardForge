import { describe, expect, it } from 'vitest';
import { computeOverlayInsets } from '@/shared/overlaySafeZones';
import { COARSE_QUERY, overlaps, placePopover } from '@/features/guide/components/GuideSurface';
import { selectionBarDensity } from '@/features/desk/model/selectionBarDensity';

const laptop = { width: 1440, height: 900 };
const phone = { width: 390, height: 844 };

describe('overlay safe zones', () => {
  it('turns the rail, toolbars, zoom strip and an open drawer into insets', () => {
    const insets = computeOverlayInsets([
      { edge: 'left', rect: { top: 0, left: 0, width: 88, height: 900 } },
      { edge: 'top', rect: { top: 0, left: 88, width: 1352, height: 56 } },
      { edge: 'top', rect: { top: 56, left: 88, width: 1352, height: 60 } },
      { edge: 'bottom', rect: { top: 852, left: 88, width: 1352, height: 48 } },
      { edge: 'bottom', rect: { top: 800, left: 900, width: 520, height: 44 } },
      { edge: 'auto', rect: { top: 56, left: 893, width: 547, height: 796 } },
    ], laptop);
    expect(insets).toEqual({ top: 116, left: 88, bottom: 100, right: 547 });
  });

  it('reads an auto panel as a bottom sheet on a phone and ignores hidden chrome', () => {
    const insets = computeOverlayInsets([
      { edge: 'auto', rect: { top: 420, left: 0, width: 390, height: 424 } },
      { edge: 'left', rect: { top: 0, left: 0, width: 0, height: 0 } },
    ], phone);
    expect(insets).toEqual({ top: 0, left: 0, bottom: 424, right: 0 });
  });

  it('never lets an edge swallow the screen', () => {
    const insets = computeOverlayInsets([
      { edge: 'top', rect: { top: 0, left: 0, width: 390, height: 700 } },
      { edge: 'bottom', rect: { top: 10, left: 0, width: 390, height: 834 } },
    ], phone);
    expect(insets.top).toBeLessThanOrEqual(phone.height / 2);
    expect(phone.height - insets.bottom).toBeGreaterThanOrEqual(120);
  });
});

describe('Guide placement inside the free area', () => {
  const size = { width: 320, height: 160 };
  it('keeps a Quick Start card off the zone rail and below the toolbars', () => {
    const area = { top: 116, left: 88, width: 1440, height: 800 };
    const railControl = { top: 140, left: 8, width: 72, height: 56 };
    const placed = placePopover([railControl], size, area);
    expect(placed).not.toBeNull();
    expect(placed!.left).toBeGreaterThanOrEqual(area.left + 12);
    expect(placed!.top).toBeGreaterThanOrEqual(area.top + 12);
    expect(placed!.top + size.height).toBeLessThanOrEqual(area.height - 12);
    expect(overlaps({ ...placed!, ...size }, railControl)).toBe(false);
  });

  it('keeps clear of an open drawer on the right', () => {
    const area = { top: 116, left: 88, width: 893, height: 800 };
    const placed = placePopover([{ top: 300, left: 700, width: 120, height: 40 }], size, area);
    expect(placed && placed.left + size.width).toBeLessThanOrEqual(area.width - 12);
  });
});

it('words tips for touch on any screen without hover, not only by width', () => {
  expect(COARSE_QUERY).toContain('(pointer: coarse)');
  expect(COARSE_QUERY).toContain('(hover: none)');
});

it('folds Set selection actions into More before they overflow', () => {
  expect(selectionBarDensity(360, true)).toBe('compact');
  expect(selectionBarDensity(700, true)).toBe('primary');
  expect(selectionBarDensity(1100, true)).toBe('primary');
  expect(selectionBarDensity(1100, false)).toBe('full');
  expect(selectionBarDensity(1300, true)).toBe('full');
});
