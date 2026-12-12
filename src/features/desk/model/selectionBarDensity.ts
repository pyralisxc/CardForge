/**
 * How much of the Set's selection toolbar fits inline. The count, Edit and Clear always show; the rest moves
 * into the toolbar's More menu instead of overflowing sideways behind a scrollbar.
 * - compact: everything else is in More (phones, narrow panes).
 * - primary: reorder, Duplicate and Remove show inline; Move to Set and tags are in More.
 * - full: every action shows inline and there is no More menu.
 */
export type SelectionBarDensity = 'compact' | 'primary' | 'full';

/** The widths (px of the toolbar itself) each density needs, measured with the longest labels. */
export const SELECTION_BAR_PRIMARY_WIDTH = 560;
export const SELECTION_BAR_FULL_WIDTH = 1240;

export const selectionBarDensity = (width: number, hasMoveTargets: boolean): SelectionBarDensity =>
  width >= (hasMoveTargets ? SELECTION_BAR_FULL_WIDTH : SELECTION_BAR_FULL_WIDTH - 300) ? 'full'
    : width >= SELECTION_BAR_PRIMARY_WIDTH ? 'primary'
      : 'compact';
