import { getCardPhysicalSizeMm, type DisplayCard } from '@/domain/rendering';

export interface DeskSetPresentationFootprint {
  width: number;
  height: number;
  visualHeight: number;
  /** Space above the front card so the fan's raised corners stay in the tile. */
  stackTop?: number;
  physical: boolean;
}

/**
 * The settled Desk fan, mirrored from AuthoredObjectPreview.module.css
 * (`.stack[data-physical-scale='true']`): each card's translate as a share of
 * its own box, then its rotation in degrees.
 */
const DESK_FAN = [
  { dy: 0, deg: 0 },
  { dy: 0.05, deg: -7 },
  { dy: 0.06, deg: 7 },
  { dy: 0.12, deg: -14 },
  { dy: 0.12, deg: 14 },
] as const;

/**
 * How far the fanned cards reach above and below the front card. Transforms
 * do not take layout space, so the footprint has to reserve this itself or
 * the lower cards land on the Set's title. Both transform origins the stack
 * uses (settled inline cards rotate from their top-left corner, the plain
 * preview from 50% 80%) are measured and the larger reach wins.
 */
export const getDeskFanBlockExtents = (count: number, widthMm: number, heightMm: number) => {
  let above = 0;
  let below = 0;
  const origins = [[0, 0], [widthMm * 0.5, heightMm * 0.8]] as const;
  const corners = [[0, 0], [widthMm, 0], [0, heightMm], [widthMm, heightMm]] as const;
  for (const fan of DESK_FAN.slice(0, Math.min(5, Math.max(0, count)))) {
    const radians = (fan.deg * Math.PI) / 180;
    for (const [ox, oy] of origins) {
      for (const [cx, cy] of corners) {
        const y = (cx - ox) * Math.sin(radians) + (cy - oy) * Math.cos(radians) + oy + fan.dy * heightMm;
        above = Math.max(above, -y);
        below = Math.max(below, y - heightMm);
      }
    }
  }
  return { above, below };
};

export const DEFAULT_DESK_SET_FOOTPRINT: DeskSetPresentationFootprint = {
  width: 82,
  height: 126,
  visualHeight: 90,
  physical: false,
};

/**
 * A collapsed Set is a presentation proxy, not a physical container. Its
 * footprint reflects the largest contained Artifact plus modest stack/chrome
 * space, so different physical work reads at a meaningful relative scale
 * without pretending the collapsed proxy is itself printable.
 */
export const getDeskSetPresentationFootprint = (
  cards: readonly DisplayCard[],
): DeskSetPresentationFootprint => {
  if (cards.length === 0) return DEFAULT_DESK_SET_FOOTPRINT;
  const sizes = cards.map((card) => getCardPhysicalSizeMm(card));
  const contentWidth = Math.max(...sizes.map((size) => size.widthMm));
  const contentHeight = Math.max(...sizes.map((size) => size.heightMm));
  const fanInline = cards.length > 1 ? Math.min(24, 6 + Math.max(0, cards.length - 2) * 4) : 0;
  const fan = getDeskFanBlockExtents(cards.length, contentWidth, contentHeight);
  const stackTop = Math.ceil(fan.above) + 4;
  const visualHeight = contentHeight + stackTop + Math.ceil(fan.below) + 4;
  return {
    width: contentWidth + fanInline + 18,
    height: visualHeight + 36,
    visualHeight,
    stackTop,
    physical: true,
  };
};
