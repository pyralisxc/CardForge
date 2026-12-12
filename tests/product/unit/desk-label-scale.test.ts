import { describe, expect, it } from 'vitest';
import { DESK_LABEL_MAX_SCREEN_SCALE, getDeskLabelScale } from '@/features/desk/model/deskLabelScale';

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
