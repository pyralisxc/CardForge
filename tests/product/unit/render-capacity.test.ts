import { describe, expect, it, vi } from 'vitest';

import { RenderCapacityError, withRenderCapacity } from '@/features/render-artifacts/server/renderCapacity';
import { describeAgentBoundaryFailure } from '@/shared/boundaryFailure';

const request = { ownerUserId: 'user-1', perOwnerLimit: 1, globalLimit: 2 };

describe('server-side render capacity', () => {
  it('holds a durable lease for the render and releases it afterwards', async () => {
    const rpc = vi.fn(async (name: string) => ({ data: name === 'cardforge_acquire_render_lease' ? 'acquired' : true, error: null }));
    await expect(withRenderCapacity(request, async () => 'rendered', { rpc })).resolves.toBe('rendered');
    expect(rpc).toHaveBeenNthCalledWith(1, 'cardforge_acquire_render_lease', expect.objectContaining({ p_owner_limit: 1, p_global_limit: 2 }));
    expect(rpc).toHaveBeenNthCalledWith(2, 'cardforge_release_render_lease', expect.objectContaining({ p_lease_id: expect.any(String) }));
  });

  it('releases the lease when the render fails', async () => {
    const rpc = vi.fn(async (name: string) => ({ data: name === 'cardforge_acquire_render_lease' ? 'acquired' : true, error: null }));
    await expect(withRenderCapacity(request, async () => { throw new Error('chromium crashed'); }, { rpc })).rejects.toThrow('chromium crashed');
    expect(rpc).toHaveBeenCalledWith('cardforge_release_render_lease', expect.anything());
  });

  it('refuses without launching when the account or the renderer is busy', async () => {
    const run = vi.fn();
    const owner = await withRenderCapacity(request, run, { rpc: async () => ({ data: 'owner_busy', error: null }) }).catch((error: unknown) => error);
    const global = await withRenderCapacity(request, run, { rpc: async () => ({ data: 'global_busy', error: null }) }).catch((error: unknown) => error);
    expect(run).not.toHaveBeenCalled();
    expect(owner).toBeInstanceOf(RenderCapacityError);
    expect(describeAgentBoundaryFailure(owner)).toMatchObject({ status: 429, kind: 'limit', retryable: true });
    expect(global).toBeInstanceOf(RenderCapacityError);
    expect(describeAgentBoundaryFailure(global)).toMatchObject({ status: 503, kind: 'unavailable', retryable: true });
    expect((global as Error).message).toMatch(/busy right now\. Try again/);
  });

  it('falls back to a per-instance cap before the lease migration exists', async () => {
    const missing = { rpc: async () => ({ data: null, error: { code: 'PGRST202' } }) };
    let finish!: () => void;
    const first = withRenderCapacity(request, () => new Promise<string>((resolve) => { finish = () => resolve('first'); }), missing);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await expect(withRenderCapacity(request, async () => 'second', missing)).rejects.toBeInstanceOf(RenderCapacityError);
    finish();
    await expect(first).resolves.toBe('first');
    await expect(withRenderCapacity(request, async () => 'third', missing)).resolves.toBe('third');
  });
});
