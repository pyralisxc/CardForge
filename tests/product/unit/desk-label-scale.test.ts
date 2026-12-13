import { describe, expect, it } from 'vitest';
import { DESK_CHROME_MAX_SCREEN_SCALE, DESK_LABEL_MAX_SCREEN_SCALE, getDeskChromeScale, getDeskLabelScale } from '@/features/desk/model/deskLabelScale';

describe('Desk Set label scale', () => {
  it('leaves labels alone at ordinary zoom levels', () => {
    expect(getDeskLabelScale(0.2)).toBe(1);
    expect(getDeskLabelScale(1)).toBe(1);
    expect(getDeskLabelScale(DESK_LABEL_MAX_SCREEN_SCALE)).toBe(1);
  });

  it('caps the on-screen label size when Fit Work zooms in on a few Sets', () => {
    for (const zoom of [2, 3, 4]) {
      expect(getDeskLabelScale(zoom) * zoom).toBeCloseTo(DESK_LABEL_MAX_SCREEN_SCALE);
    }
  });

  it('falls back to the natural size for an invalid zoom', () => {
    expect(getDeskLabelScale(Number.NaN)).toBe(1);
    expect(getDeskLabelScale(Number.POSITIVE_INFINITY)).toBe(1);
  });
});

describe('Desk tile controls scale', () => {
  it('keeps controls at normal size when a Set is zoomed in', () => {
    expect(getDeskChromeScale(0.5)).toBe(1);
    expect(getDeskChromeScale(DESK_CHROME_MAX_SCREEN_SCALE)).toBe(1);
    expect(getDeskChromeScale(3.66) * 3.66).toBeCloseTo(DESK_CHROME_MAX_SCREEN_SCALE);
    expect(getDeskChromeScale(Number.NaN)).toBe(1);
  });
});
