import { createHash, randomUUID } from 'node:crypto';

import { getSupabaseServerClient } from '@/infrastructure/database/supabaseServer';

interface LeaseClient {
  rpc: (
    name: string,
    parameters: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: unknown }>;
}

export interface RenderCapacityRequest {
  ownerUserId: string;
  /** Renders this account may run at the same time. */
  perOwnerLimit: number;
  /** Renders allowed at the same time across all accounts. */
  globalLimit: number;
}

/** A server-side render was refused because the renderer is already at capacity. Nothing was rendered. */
export class RenderCapacityError extends Error {
  readonly retryable = true;

  constructor(
    public readonly scope: 'owner' | 'global',
    public readonly status: 429 | 503 = scope === 'owner' ? 429 : 503,
    public readonly retryAfterSeconds = scope === 'owner' ? 20 : 30,
  ) {
    super(scope === 'owner'
      ? 'A CardForge preview for your account is already rendering. Wait for it to finish, then try again.'
      : 'CardForge’s preview renderer is busy right now. Try again in a minute.');
    this.name = 'RenderCapacityError';
  }
}

/** Longest a lease may be held; a crashed render frees its slot after this. */
export const RENDER_LEASE_TTL_SECONDS = 120;

const ownerKey = (ownerUserId: string) => createHash('sha256').update(`render-lease:${ownerUserId}`).digest('hex');

const isMissingFunction = (error: unknown): boolean => {
  const code = (error as { code?: unknown } | null)?.code;
  return code === 'PGRST202' || code === '42883' || code === 'PGRST205' || code === '42P01';
};

// Per-instance fallback used only until the lease migration exists, so a
// Preview without it still bounds renders on each server instance.
const localLeases = new Map<string, string>();

const acquireLocal = ({ ownerUserId, perOwnerLimit, globalLimit }: RenderCapacityRequest): (() => void) => {
  const key = ownerKey(ownerUserId);
  const owned = [...localLeases.values()].filter((value) => value === key).length;
  if (owned >= perOwnerLimit) throw new RenderCapacityError('owner');
  if (localLeases.size >= globalLimit) throw new RenderCapacityError('global');
  const leaseId = randomUUID();
  localLeases.set(leaseId, key);
  return () => { localLeases.delete(leaseId); };
};

/**
 * Hold one render slot for the duration of `run`. Slots are counted per
 * account and across all accounts; a full renderer refuses immediately with a
 * plain "busy, try again" error instead of queueing Chromium launches.
 */
export const withRenderCapacity = async <Result>(
  request: RenderCapacityRequest,
  run: () => Promise<Result>,
  client: LeaseClient | null = getSupabaseServerClient(),
): Promise<Result> => {
  let release: () => Promise<void> | void;
  if (!client) {
    release = acquireLocal(request);
  } else {
    const leaseId = randomUUID();
    const { data, error } = await client.rpc('cardforge_acquire_render_lease', {
      p_lease_id: leaseId,
      p_owner_key_hash: ownerKey(request.ownerUserId),
      p_owner_limit: request.perOwnerLimit,
      p_global_limit: request.globalLimit,
      p_ttl_seconds: RENDER_LEASE_TTL_SECONDS,
    });
    if (error && isMissingFunction(error)) {
      release = acquireLocal(request);
    } else if (error || typeof data !== 'string') {
      console.error('Render capacity check failed:', error);
      throw new RenderCapacityError('global');
    } else if (data === 'owner_busy') {
      throw new RenderCapacityError('owner');
    } else if (data !== 'acquired') {
      throw new RenderCapacityError('global');
    } else {
      release = async () => {
        try {
          const { error: releaseError } = await client.rpc('cardforge_release_render_lease', { p_lease_id: leaseId });
          if (releaseError) console.error('Render lease release failed; it will expire on its own:', releaseError);
        } catch (releaseError) {
          console.error('Render lease release failed; it will expire on its own:', releaseError);
        }
      };
    }
  }
  try {
    return await run();
  } finally {
    await release();
  }
};
