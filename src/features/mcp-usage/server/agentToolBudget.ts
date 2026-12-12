import { getSupabaseServerClient } from '@/infrastructure/database/supabaseServer';
import {
  consumeRateLimit,
  hashRateLimitIdentity,
  RateLimitUnavailableError,
} from '@/infrastructure/security/abuseProtection';

interface BudgetClient {
  rpc: (
    name: string,
    parameters: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: unknown }>;
}

const isMissingFunction = (error: unknown): boolean => {
  const code = (error as { code?: unknown } | null)?.code;
  return code === 'PGRST202' || code === '42883';
};

/**
 * Durable weighted hourly budget for agent tool calls. Until the weighted
 * migration is applied it falls back to the existing one-unit limiter, so a
 * Preview without the migration still enforces a limit instead of failing.
 */
export const consumeAgentToolBudget = async ({
  action,
  identity,
  limit,
  units,
  windowSeconds = 3600,
  client = getSupabaseServerClient(),
}: {
  action: string;
  identity: string;
  limit: number;
  units: number;
  windowSeconds?: number;
  client?: BudgetClient | null;
}): Promise<{ allowed: boolean; retryAfterSeconds: number }> => {
  if (!client) throw new RateLimitUnavailableError();
  const { data, error } = await client.rpc('cardforge_consume_rate_limit_units', {
    p_key_hash: hashRateLimitIdentity(action, identity),
    p_limit: limit,
    p_window_seconds: windowSeconds,
    p_units: Math.max(1, Math.trunc(units)),
  });
  if (error && isMissingFunction(error)) {
    return consumeRateLimit({ action, identity, limit, windowSeconds, client });
  }
  if (error || typeof data !== 'boolean') {
    console.error('Agent tool budget check failed:', error);
    throw new RateLimitUnavailableError();
  }
  return { allowed: data, retryAfterSeconds: windowSeconds };
};
