import sharp from 'sharp';

import { isWatermarkRequired } from '@/domain/entitlements';

import {
  SERVER_WATERMARK_MARK_HEIGHT,
  SERVER_WATERMARK_MARK_MARKUP,
  SERVER_WATERMARK_MARK_WIDTH,
} from './watermarkMark';

// Same defaults as the browser preview watermark (card-rendering watermarkPolicy).
export const SERVER_WATERMARK_OPACITY = 0.24;
export const SERVER_WATERMARK_WIDTH_PERCENT = 68;

/**
 * Server enforcement is fail-safe: only an explicitly resolved clean-export
 * entitlement skips the stamp. Unknown, missing or unresolved entitlement
 * always watermarks.
 */
export const requiresServerWatermark = (canExportClean: boolean | null | undefined): boolean => (
  isWatermarkRequired(canExportClean === true)
);

export const getServerWatermarkPlacement = (imageWidth: number, imageHeight: number) => {
  const width = Math.max(1, Math.min(imageWidth, Math.round(imageWidth * SERVER_WATERMARK_WIDTH_PERCENT / 100)));
  const height = Math.max(1, Math.min(imageHeight, Math.round(width * SERVER_WATERMARK_MARK_HEIGHT / SERVER_WATERMARK_MARK_WIDTH)));
  return {
    width,
    height,
    left: Math.round((imageWidth - width) / 2),
    top: Math.round((imageHeight - height) / 2),
  };
};

const watermarkSvg = (width: number, height: number): Buffer => Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${SERVER_WATERMARK_MARK_WIDTH} ${SERVER_WATERMARK_MARK_HEIGHT}" preserveAspectRatio="xMidYMid meet"><g opacity="${SERVER_WATERMARK_OPACITY}">${SERVER_WATERMARK_MARK_MARKUP}</g></svg>`,
);

/** Stamps the CardForge watermark into finished PNG bytes on the server. */
export const applyServerWatermark = async (bytes: Buffer): Promise<Buffer> => {
  const metadata = await sharp(bytes, { failOn: 'error' }).metadata();
  if (!metadata.width || !metadata.height) {
    throw new Error('CardForge could not read the rendered image to apply its watermark.');
  }
  const placement = getServerWatermarkPlacement(metadata.width, metadata.height);
  return sharp(bytes, { failOn: 'error' })
    .composite([{
      input: watermarkSvg(placement.width, placement.height),
      left: placement.left,
      top: placement.top,
    }])
    .png({ compressionLevel: 9 })
    .toBuffer();
};
