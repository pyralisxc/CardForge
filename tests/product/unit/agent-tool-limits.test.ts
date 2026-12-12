import { beforeEach, describe, expect, it, vi } from 'vitest';

const f = vi.hoisted(() => ({
  budget: vi.fn(),
  access: vi.fn(),
}));

vi.mock('server-only', () => ({}));
// Overrides the always-allow stub from vitest.setup.ts so the transport test sees real decisions.
vi.mock('@/features/mcp-usage/server/agentToolBudget', () => ({ consumeAgentToolBudget: f.budget }));
vi.mock('@/features/studio-documents/server/mcpStudioAccess', () => ({
  getMcpStudioAccess: () => { throw new Error('The limiter must not use the enrollment path.'); },
  getMcpStudioReadAccess: f.access,
}));

import {
  AGENT_RATE_LIMITS,
  agentToolWeight,
  resolveAgentRateTier,
} from '@/features/mcp-usage/lib/mcpUsage';
import {
  currentAgentRateTier,
  limitAgentToolCalls,
  memoizeForAgentToolCall,
} from '@/features/mcp-usage/server/agentToolLimiter';
import { cardForgeMcpHandler } from '@/features/studio-documents/server/mcpServer';
import { RateLimitExceededError, RateLimitUnavailableError } from '@/infrastructure/security/abuseProtection';
import { describeAgentBoundaryFailure } from '@/shared/boundaryFailure';

type Handler = (...args: unknown[]) => Promise<unknown>;
const fakeServer = () => {
  const handlers = new Map<string, Handler>();
  return {
    handlers,
    registerTool: (name: string, _config: unknown, handler: Handler) => { handlers.set(name, handler); },
  };
};

describe('agent limits by plan', () => {
  it('resolves the limit tier from the server-side entitlement', () => {
    expect(resolveAgentRateTier({ accessMode: 'free' })).toBe('free');
    expect(resolveAgentRateTier({ accessMode: 'paid', paidPlan: 'creator' })).toBe('creator');
    expect(resolveAgentRateTier({ accessMode: 'paid', paidPlan: 'designer' })).toBe('designer');
    expect(resolveAgentRateTier({ accessMode: 'contributor' })).toBe('designer');
    expect(resolveAgentRateTier({ accessMode: 'free', isOwner: true })).toBe('owner');
    expect(resolveAgentRateTier({})).toBe('free');
  });

  it('gives Free the least room and paid plans more', () => {
    for (const key of ['actionUnitsPerHour', 'uncachedRendersPerHour', 'draftWritesPerHour', 'concurrentRenders'] as const) {
      expect(AGENT_RATE_LIMITS.free[key]).toBeLessThanOrEqual(AGENT_RATE_LIMITS.creator[key]);
      expect(AGENT_RATE_LIMITS.creator[key]).toBeLessThanOrEqual(AGENT_RATE_LIMITS.designer[key]);
    }
    expect(AGENT_RATE_LIMITS.free.actionUnitsPerHour).toBeLessThan(AGENT_RATE_LIMITS.creator.actionUnitsPerHour);
  });

  it('weighs render tools more heavily than ordinary tools', () => {
    expect(agentToolWeight('preview_template_draft')).toBeGreaterThan(1);
    expect(agentToolWeight('export_saved_source')).toBeGreaterThan(1);
    expect(agentToolWeight('find_in_library')).toBe(1);
  });
});

describe('limitAgentToolCalls', () => {
  beforeEach(() => vi.clearAllMocks());

  it('charges before the tool runs and exposes the resolved tier inside it', async () => {
    const server = fakeServer();
    const charge = vi.fn(async () => undefined);
    const load = vi.fn(async () => 'account');
    limitAgentToolCalls(server, {
      resolveSubject: async () => ({ userId: 'user-1', tier: 'creator' }),
      toolError: (error) => ({ isError: true, error }),
      charge,
    });
    server.registerTool('find_in_library', {}, async (input: unknown) => {
      expect(charge).toHaveBeenCalledWith({ toolName: 'find_in_library', subject: { userId: 'user-1', tier: 'creator' } });
      await memoizeForAgentToolCall('k', load);
      await memoizeForAgentToolCall('k', load);
      return { input, tier: currentAgentRateTier() };
    });
    await expect(server.handlers.get('find_in_library')!({ q: 'x' })).resolves.toEqual({ input: { q: 'x' }, tier: 'creator' });
    expect(load).toHaveBeenCalledTimes(1);
    expect(currentAgentRateTier()).toBeNull();
  });

  it('returns a plain limit error without running the tool when the budget is spent', async () => {
    const server = fakeServer();
    const tool = vi.fn();
    const charge = vi.fn(async () => { throw new RateLimitExceededError('limit', 3600, { resource: 'agent_actions', maximum: 60, unit: 'action_units_per_hour' }); });
    limitAgentToolCalls(server, { resolveSubject: async () => ({ userId: 'u', tier: 'free' }), toolError: (error) => ({ isError: true, error }), charge });
    server.registerTool('upsert_card', {}, tool);
    const result = await server.handlers.get('upsert_card')!({}) as { isError: boolean; error: unknown };
    expect(result.isError).toBe(true);
    expect(tool).not.toHaveBeenCalled();
    expect(describeAgentBoundaryFailure(result.error)).toMatchObject({ kind: 'limit', retryable: true, retryAfterSeconds: 3600 });
  });

  it('never runs a tool whose caller cannot be identified', async () => {
    const server = fakeServer();
    const tool = vi.fn();
    limitAgentToolCalls(server, {
      resolveSubject: async () => { throw Object.assign(new Error('A linked CardForge account is required.'), { status: 401 }); },
      toolError: (error) => ({ isError: true, error }),
    });
    server.registerTool('open_work', {}, tool);
    await expect(server.handlers.get('open_work')!({})).resolves.toMatchObject({ isError: true });
    expect(tool).not.toHaveBeenCalled();
  });
});

describe('every Studio MCP tool passes the per-plan limiter', () => {
  const call = async (name: string, args: object) => {
    const response = await cardForgeMcpHandler(new Request('https://cardforge.test/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    }));
    const body = await response.text();
    return JSON.parse(body.split('\n').find((line) => line.startsWith('data: '))!.slice(6));
  };

  beforeEach(() => {
    vi.clearAllMocks();
    f.access.mockResolvedValue({ user: { id: 'free-user' }, isOwner: false, entitlement: { accessMode: 'free', paidPlan: null } });
  });

  it('refuses a Free account over its hourly budget with a plain message', async () => {
    f.budget.mockResolvedValue({ allowed: false, retryAfterSeconds: 3600 });
    const result = await call('get_cardforge_capabilities', {});
    expect(f.budget).toHaveBeenCalledWith(expect.objectContaining({
      action: 'agent-tool-units',
      identity: 'free-user',
      limit: AGENT_RATE_LIMITS.free.actionUnitsPerHour,
      units: 1,
    }));
    expect(result.result.isError).toBe(true);
    expect(result.result.content[0].text).toMatch(/this hour’s limit for assistant actions/);
    expect(result.result._meta['cardforge/boundaryFailure']).toMatchObject({ kind: 'limit', limit: { resource: 'agent_actions' } });
  });

  it('charges a render tool its heavier weight against a Designer budget', async () => {
    f.access.mockResolvedValue({ user: { id: 'designer-user' }, isOwner: false, entitlement: { accessMode: 'paid', paidPlan: 'designer' } });
    f.budget.mockResolvedValue({ allowed: false, retryAfterSeconds: 3600 });
    await call('preview_template_draft', { documentId: '11111111-1111-4111-8111-111111111111' });
    expect(f.budget).toHaveBeenCalledWith(expect.objectContaining({
      identity: 'designer-user',
      limit: AGENT_RATE_LIMITS.designer.actionUnitsPerHour,
      units: agentToolWeight('preview_template_draft'),
    }));
  });

  it('fails closed when the budget cannot be checked', async () => {
    f.budget.mockRejectedValue(new RateLimitUnavailableError());
    const result = await call('get_cardforge_capabilities', {});
    expect(result.result.isError).toBe(true);
    expect(result.result._meta['cardforge/boundaryFailure']).toMatchObject({ kind: 'unavailable', retryable: true });
  });
});

describe('consumeAgentToolBudget', () => {
  it('sends weighted units and falls back to the one-unit limiter before the migration exists', async () => {
    const { consumeAgentToolBudget } = await vi.importActual<typeof import('@/features/mcp-usage/server/agentToolBudget')>('@/features/mcp-usage/server/agentToolBudget');
    const rpc = vi.fn(async (name: string) => (
      name === 'cardforge_consume_rate_limit_units'
        ? { data: null, error: { code: 'PGRST202' } }
        : { data: true, error: null }
    ));
    await expect(consumeAgentToolBudget({ action: 'agent-tool-units', identity: 'u', limit: 60, units: 5, client: { rpc } }))
      .resolves.toEqual({ allowed: true, retryAfterSeconds: 3600 });
    expect(rpc).toHaveBeenNthCalledWith(1, 'cardforge_consume_rate_limit_units', expect.objectContaining({ p_limit: 60, p_units: 5, p_window_seconds: 3600 }));
    expect(rpc).toHaveBeenNthCalledWith(2, 'cardforge_consume_rate_limit', expect.objectContaining({ p_limit: 60 }));
  });

  it('reports unavailable instead of allowing when the check errors', async () => {
    const { consumeAgentToolBudget } = await vi.importActual<typeof import('@/features/mcp-usage/server/agentToolBudget')>('@/features/mcp-usage/server/agentToolBudget');
    const rpc = vi.fn(async () => ({ data: null, error: { code: '57014' } }));
    await expect(consumeAgentToolBudget({ action: 'a', identity: 'u', limit: 1, units: 1, client: { rpc } })).rejects.toBeInstanceOf(RateLimitUnavailableError);
    await expect(consumeAgentToolBudget({ action: 'a', identity: 'u', limit: 1, units: 1, client: null })).rejects.toBeInstanceOf(RateLimitUnavailableError);
  });
});
