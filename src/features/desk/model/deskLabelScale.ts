/**
 * Desk Set labels live inside the zoomed Desk world, so they grow with the
 * camera. Past this on-screen multiple the label is counter-scaled: cards keep
 * zooming, but names and summaries stay readable instead of ballooning and
 * truncating when Fit Work frames one or two Sets.
 */
export const DESK_LABEL_MAX_SCREEN_SCALE = 1.5;

export const getDeskLabelScale = (zoom: number): number => {
  if (!Number.isFinite(zoom) || zoom <= DESK_LABEL_MAX_SCREEN_SCALE) return 1;
  return DESK_LABEL_MAX_SCREEN_SCALE / zoom;
};

/**
 * Tile controls (Open, More, flip) and the selection outline are interface,
 * not artwork. Past normal size they are counter-scaled so a Set framed by
 * Fit Work keeps ordinary buttons instead of ones several times larger.
 * Below normal size they shrink with the tile, so a crowded Desk stays legible.
 */
export const DESK_CHROME_MAX_SCREEN_SCALE = 1;

export const getDeskChromeScale = (zoom: number): number => {
  if (!Number.isFinite(zoom) || zoom <= DESK_CHROME_MAX_SCREEN_SCALE) return 1;
  return DESK_CHROME_MAX_SCREEN_SCALE / zoom;
};
