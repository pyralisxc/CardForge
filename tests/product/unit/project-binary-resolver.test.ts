import { describe, expect, it, vi } from 'vitest';

import { BROWSER_PROJECT_ASSET_REFERENCE_PREFIX } from '@/features/project/client/assets';
import { createProjectBinaryAssetResolver } from '@/features/project/client/persistence-binaries';
import { resolveFreeformImageUrl } from '@/features/card-rendering/model/elementStyles';

describe('Project binary asset resolver', () => {
  it('keeps durable references lazy and revokes object URLs after the final consumer', async () => {
    const loadBlob = vi.fn(async () => new Blob(['asset-bytes'], { type: 'image/png' }));
    const createObjectURL = vi.fn(() => 'blob:cardforge/asset-1');
    const revokeObjectURL = vi.fn();
    const resolver = createProjectBinaryAssetResolver({
      loadBlob,
      urlApi: { createObjectURL, revokeObjectURL },
    });
    const reference = `${BROWSER_PROJECT_ASSET_REFERENCE_PREFIX}${'a'.repeat(64)}`;

    const first = await resolver.acquire(reference);
    const second = await resolver.acquire(reference);

    expect(first.url).toBe('blob:cardforge/asset-1');
    expect(first.mimeType).toBe('image/png');
    expect(second.url).toBe(first.url);
    expect(loadBlob).toHaveBeenCalledOnce();
    first.release();
    expect(revokeObjectURL).not.toHaveBeenCalled();
    second.release();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:cardforge/asset-1');
  });

  it('keeps an art URL open briefly after its last copy so the next copy paints it at once', async () => {
    vi.useFakeTimers();
    try {
      const revokeObjectURL = vi.fn();
      const resolver = createProjectBinaryAssetResolver({
        loadBlob: async () => new Blob(['asset-bytes'], { type: 'image/png' }),
        urlApi: { createObjectURL: vi.fn(() => 'blob:cardforge/held'), revokeObjectURL },
        releaseGraceMs: 1_000,
      });
      const reference = `${BROWSER_PROJECT_ASSET_REFERENCE_PREFIX}${'c'.repeat(64)}`;
      expect(resolver.peek(reference)).toBeUndefined();

      const tileCopy = await resolver.acquire(reference);
      expect(resolver.peek(reference)).toEqual({ url: 'blob:cardforge/held', mimeType: 'image/png' });
      tileCopy.release();
      expect(revokeObjectURL).not.toHaveBeenCalled();
      expect(resolver.peek(reference)?.url).toBe('blob:cardforge/held');

      const sceneCopy = await resolver.acquire(reference);
      vi.advanceTimersByTime(2_000);
      expect(revokeObjectURL).not.toHaveBeenCalled();
      sceneCopy.release();
      vi.advanceTimersByTime(999);
      expect(revokeObjectURL).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:cardforge/held');
      expect(resolver.peek(reference)).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it('loads a scoped browser Blob without exposing Base64 to the consumer', async () => {
    const { createScopedProjectBinaryAssetResolver } = await import('@/features/project/client/persistence-binaries');
    const readBlob = vi.fn(async () => new Blob(['scoped-bytes'], { type: 'image/webp' }));
    const createObjectURL = vi.fn(() => 'blob:cardforge/scoped');
    const resolver = createScopedProjectBinaryAssetResolver(
      'account:user/a',
      readBlob,
      { createObjectURL, revokeObjectURL: vi.fn() },
    );
    const reference = `${BROWSER_PROJECT_ASSET_REFERENCE_PREFIX}${'b'.repeat(64)}`;

    const handle = await resolver.acquire(reference);

    expect(handle.url).toBe('blob:cardforge/scoped');
    expect(readBlob).toHaveBeenCalledWith(`project-content-asset:account%3Auser%2Fa:${'b'.repeat(64)}`);
    expect(readBlob.mock.results[0]?.value).toBeInstanceOf(Promise);
    handle.release();
  });

  it('passes provider and legacy URLs through without allocating object URLs', async () => {
    const loadBlob = vi.fn();
    const resolver = createProjectBinaryAssetResolver({
      loadBlob,
      urlApi: { createObjectURL: vi.fn(), revokeObjectURL: vi.fn() },
    });

    const handle = await resolver.acquire('https://cdn.example/card.png');
    expect(handle.url).toBe('https://cdn.example/card.png');
    handle.release();
    expect(loadBlob).not.toHaveBeenCalled();
  });

  it('preserves a durable reference until the mounted rendering boundary resolves it', () => {
    const reference = `${BROWSER_PROJECT_ASSET_REFERENCE_PREFIX}${'c'.repeat(64)}`;

    expect(resolveFreeformImageUrl({
      id: 'artwork',
      name: 'Artwork',
      type: 'image',
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      zIndex: 1,
      imageSource: reference,
    }, {}, 'Artwork')).toBe(reference);
  });

  it.each([100, 500, 1000] as const)('releases every object URL across repeated %i-image resolver cycles', async (assetCount) => {
    let activeUrls = 0;
    let peakUrls = 0;
    const resolver = createProjectBinaryAssetResolver({
      loadBlob: async (assetId) => new Blob([assetId], { type: 'image/svg+xml' }),
      urlApi: {
        createObjectURL: () => {
          activeUrls += 1;
          peakUrls = Math.max(peakUrls, activeUrls);
          return `blob:cardforge/${activeUrls}`;
        },
        revokeObjectURL: () => {
          activeUrls -= 1;
        },
      },
    });
    const references = Array.from({ length: assetCount }, (_, index) => (
      `${BROWSER_PROJECT_ASSET_REFERENCE_PREFIX}${index.toString(16).padStart(64, '0')}`
    ));

    for (let cycle = 0; cycle < 3; cycle += 1) {
      const handles = await Promise.all(references.map((reference) => resolver.acquire(reference)));
      expect(activeUrls).toBe(assetCount);
      handles.forEach((handle) => handle.release());
      expect(activeUrls).toBe(0);
    }

    expect(peakUrls).toBe(assetCount);
    resolver.dispose();
    expect(activeUrls).toBe(0);
  }, 30_000);
});
