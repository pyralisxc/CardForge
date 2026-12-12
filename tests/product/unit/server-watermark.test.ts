import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import {
  applyServerWatermark,
  getServerWatermarkPlacement,
  requiresServerWatermark,
  SERVER_WATERMARK_OPACITY,
  SERVER_WATERMARK_WIDTH_PERCENT,
} from '@/features/render-artifacts/server/serverWatermark';
import { SERVER_WATERMARK_MARK_MARKUP } from '@/features/render-artifacts/server/watermarkMark';
import {
  GENERATED_PREVIEW_WATERMARK_OPACITY,
  GENERATED_PREVIEW_WATERMARK_WIDTH_PERCENT,
} from '@/features/card-rendering/model/watermarkPolicy';

const whiteCard = (width = 300, height = 420) => sharp({
  create: { width, height, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } },
}).png().toBuffer();

const rawPixels = async (bytes: Buffer) => sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });

describe('server watermark enforcement', () => {
  it('fails safe: only an explicit clean entitlement skips the watermark', () => {
    expect(requiresServerWatermark(true)).toBe(false);
    expect(requiresServerWatermark(false)).toBe(true);
    expect(requiresServerWatermark(undefined)).toBe(true);
    expect(requiresServerWatermark(null)).toBe(true);
  });

  it('matches the browser preview watermark defaults', () => {
    expect(SERVER_WATERMARK_OPACITY).toBe(GENERATED_PREVIEW_WATERMARK_OPACITY);
    expect(SERVER_WATERMARK_WIDTH_PERCENT).toBe(GENERATED_PREVIEW_WATERMARK_WIDTH_PERCENT);
  });

  it('uses outline paths so it renders without host fonts', () => {
    expect(SERVER_WATERMARK_MARK_MARKUP).not.toMatch(/<text/u);
    expect(SERVER_WATERMARK_MARK_MARKUP).toContain('<path');
  });

  it('centres the mark at the configured width', () => {
    expect(getServerWatermarkPlacement(300, 420)).toEqual({ width: 204, height: 53, left: 48, top: 184 });
  });

  it('stamps visible pixels into the centre and keeps the image size and edges', async () => {
    const source = await whiteCard();
    const stamped = await applyServerWatermark(source);
    const meta = await sharp(stamped).metadata();
    expect(meta.format).toBe('png');
    expect([meta.width, meta.height]).toEqual([300, 420]);

    const before = await rawPixels(source);
    const after = await rawPixels(stamped);
    const placement = getServerWatermarkPlacement(300, 420);
    let changedInside = 0;
    let changedOutside = 0;
    for (let y = 0; y < 420; y += 1) {
      for (let x = 0; x < 300; x += 1) {
        const offset = (y * 300 + x) * 4;
        const changed = before.data[offset] !== after.data[offset]
          || before.data[offset + 1] !== after.data[offset + 1]
          || before.data[offset + 2] !== after.data[offset + 2];
        const inside = x >= placement.left && x < placement.left + placement.width
          && y >= placement.top && y < placement.top + placement.height;
        if (changed && inside) changedInside += 1;
        if (changed && !inside) changedOutside += 1;
      }
    }
    expect(changedInside).toBeGreaterThan(500);
    expect(changedOutside).toBe(0);
  });

  it('refuses bytes that are not an image instead of returning them unstamped', async () => {
    await expect(applyServerWatermark(Buffer.from('not an image'))).rejects.toThrow();
  });
});
